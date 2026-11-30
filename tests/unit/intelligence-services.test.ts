import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { StartupDiscoveryService, applyFilters } from "../../src/lib/intelligence/services/discovery.ts";
import type { HistoryEntry, SearchHistoryRepo } from "../../src/lib/intelligence/services/discovery.ts";
import { ComparisonService, csvCell, toCsv } from "../../src/lib/intelligence/services/comparison-service.ts";
import type { ComparisonRepo, SavedComparison } from "../../src/lib/intelligence/services/comparison-service.ts";
import { CompetitorService } from "../../src/lib/intelligence/services/competitor-service.ts";
import { BusinessModelService } from "../../src/lib/intelligence/services/business-model-service.ts";
import { OutcomeService } from "../../src/lib/intelligence/services/outcome-service.ts";
import { EvidenceService } from "../../src/lib/intelligence/services/evidence-service.ts";
import type { SourceRepo, StoredSource } from "../../src/lib/intelligence/services/evidence-service.ts";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import type { ValidSource } from "../../src/lib/intelligence/evidence.ts";
import {
  compareRequestSchema, competitorsRequestSchema, historyQuerySchema, matchRequestSchema, searchQuerySchema, suggestionsQuerySchema,
} from "../../src/lib/validation/intelligence-schemas.ts";
import { MemCatalog, rec, U1, U2, U3, U4 } from "./intelligence-helpers.ts";

const rows = () => [
  rec({ id: U1, name: "Quibi", description: "short form mobile video streaming", industry: "Media & Entertainment", businessModel: "B2C Subscription", outcome: "UNKNOWN", foundedYear: 2018, fundingRaised: 1750, country: "US", aliases: ["Quick Bites"] }),
  rec({ id: U2, name: "Juicero", description: "cold press juicer hardware device", industry: "Hardware & Consumer Goods", foundedYear: 2013, fundingRaised: 120, outcome: "SHUT_DOWN", country: "US" }),
  rec({ id: U3, name: "=HYPERLINK(\"http://evil\")", description: "video streaming platform", industry: "Media", foundedYear: null, fundingRaised: null, country: "DE" }),
];

test("discovery: search, filter, sort, paginate, empty", async () => {
  const svc = new StartupDiscoveryService(new MemCatalog(rows()));
  const all = await svc.search({});
  assert.equal(all.total, 3);
  const q = await svc.search({ q: "video streaming" });
  assert.deepEqual(q.items.map((i) => i.id).sort(), [U1, U3].sort());
  assert.ok(q.items[0].relevance > 0);
  assert.equal((await svc.search({ outcome: "SHUT_DOWN" })).items[0].id, U2);
  assert.equal((await svc.search({ industry: "HARDWARE_CONSUMER" })).total, 1);
  assert.equal((await svc.search({ country: "de" })).items[0].id, U3);
  const f = await svc.search({ sort: "funding_desc" });
  assert.deepEqual(f.items.map((i) => i.id), [U1, U2, U3]);
  const fa = await svc.search({ sort: "funding_asc" });
  assert.equal(fa.items[2].id, U3, "nulls last");
  const p2 = await svc.search({ sort: "name_asc", page: 2, pageSize: 2 });
  assert.equal(p2.items.length, 1);
  assert.equal(p2.totalPages, 2);
  const big = await svc.search({ pageSize: 1000 });
  assert.equal(big.pageSize, 50);
  assert.deepEqual((await new StartupDiscoveryService(new MemCatalog()).search({ q: "x" })).items, []);
  assert.equal((await svc.search({ q: "zzzzqqq" })).total, 0);
});

test("discovery: filters by business model and funding stage", () => {
  const r = [rec({ id: U1, name: "A", description: "", businessModel: "B2B SaaS dashboard" }), rec({ id: U2, name: "B", description: "", fundingStage: "SEED" })];
  assert.equal(applyFilters(r, { businessModel: "SAAS" }).length, 1);
  assert.equal(applyFilters(r, { fundingStage: "SEED" })[0].id, U2);
  assert.equal(applyFilters(r, { fundingStage: "UNKNOWN" })[0].id, U1);
});

test("discovery: suggestions and history are scoped", async () => {
  const log: Array<{ userId: string; query: string }> = [];
  const history: SearchHistoryRepo = {
    async add(userId, query) { log.push({ userId, query }); },
    async list(userId): Promise<HistoryEntry[]> {
      return log.filter((l) => l.userId === userId).map((l, i) => ({ id: String(i), query: l.query, filters: null, createdAt: new Date(0) }));
    },
  };
  const svc = new StartupDiscoveryService(new MemCatalog(rows()), history);
  assert.deepEqual(await svc.suggestions("qu"), ["Quibi", "Quick Bites"]);
  assert.deepEqual(await svc.suggestions("q"), []);
  await svc.search({ q: "video" }, "u1");
  await svc.search({ q: "juicer" }, "u2");
  await svc.search({}, "u1");
  assert.deepEqual((await svc.recentSearches("u1")).map((h) => h.query), ["video"]);
  assert.deepEqual((await svc.recentSearches("u2")).map((h) => h.query), ["juicer"]);
  assert.deepEqual(await new StartupDiscoveryService(new MemCatalog(rows())).recentSearches("u1"), []);
});

class MemComparisons implements ComparisonRepo {
  items: SavedComparison[] = [];
  n = 0;
  async create(userId: string, d: { startupIds: string[]; title: string | null }) {
    const c = { id: `c${++this.n}`, userId, startupIds: d.startupIds, title: d.title, createdAt: new Date(0) };
    this.items.push(c);
    return c;
  }
  async listByUser(userId: string) { return this.items.filter((c) => c.userId === userId); }
  async getForUser(id: string, userId: string) { return this.items.find((c) => c.id === id && c.userId === userId) ?? null; }
  async deleteForUser(id: string, userId: string) {
    const i = this.items.findIndex((c) => c.id === id && c.userId === userId);
    if (i < 0) return false;
    this.items.splice(i, 1);
    return true;
  }
}

test("comparison: missing values are null, never filled; limits enforced", async () => {
  const svc = new ComparisonService(new MemCatalog(rows()), new MemComparisons());
  const r = await svc.compare([U1, U2]);
  const row = (f: string) => r.rows.find((x) => x.field === f)?.values;
  assert.deepEqual(row("fundingRaised"), [1750, 120]);
  assert.deepEqual(row("revenueModel"), [null, null]);
  assert.deepEqual(row("outcome"), [null, "SHUT_DOWN"]);
  assert.deepEqual(row("sourceCount"), [0, 0]);
  await assert.rejects(() => svc.compare([U1]), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
  await assert.rejects(() => svc.compare([U1, U1]), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
  const seven = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
  await assert.rejects(() => svc.compare(seven), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
  const withMissing = await svc.compare([U1, U2, U4]);
  assert.deepEqual(withMissing.missingStartupIds, [U4]);
  await assert.rejects(() => svc.compare([U1, U4]), (e: unknown) => e instanceof ServiceError && e.code === "NOT_FOUND");
  await assert.rejects(() => svc.save("u1", [U1, U2, U4]), (e: unknown) => e instanceof ServiceError && e.code === "NOT_FOUND");
});

test("comparison: CSV escapes formulas, quotes and marks unavailable", async () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-1"), "'-1");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\t=1"), "'\t=1");
  assert.equal(csvCell("  =1"), "'  =1");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(null), "unavailable");
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell("plain"), "plain");
  const svc = new ComparisonService(new MemCatalog(rows()), new MemComparisons());
  const csv = toCsv(await svc.compare([U1, U3]));
  const header = csv.split("\r\n")[0];
  assert.ok(header.includes(`"'=HYPERLINK(""http://evil"")"`), header);
  assert.ok(csv.includes("unavailable"));
  for (const line of csv.split("\r\n")) for (const cell of line.split(",")) assert.ok(!/^[=+@]/.test(cell), cell);
});

test("comparison: owner scoped save/list/get/delete (IDOR)", async () => {
  const svc = new ComparisonService(new MemCatalog(rows()), new MemComparisons());
  const mine = await svc.save("alice", [U1, U2], "Mine");
  assert.equal(mine.title, "Mine");
  assert.equal((await svc.list("alice")).length, 1);
  assert.equal((await svc.list("bob")).length, 0);
  await assert.rejects(() => svc.get("bob", mine.id), (e: unknown) => e instanceof ServiceError && e.code === "NOT_FOUND");
  await assert.rejects(() => svc.remove("bob", mine.id), (e: unknown) => e instanceof ServiceError && e.code === "NOT_FOUND");
  assert.equal((await svc.list("alice")).length, 1, "bob delete must not remove it");
  const got = await svc.get("alice", mine.id);
  assert.equal(got.result.startups.length, 2);
  await svc.remove("alice", mine.id);
  await assert.rejects(() => svc.get("alice", mine.id), (e: unknown) => e instanceof ServiceError);
  await assert.rejects(() => svc.get("alice", "does-not-exist"), (e: unknown) => e instanceof ServiceError);
});

test("competitor, business model and outcome services return null for unknown startups", async () => {
  const cat = new MemCatalog(rows());
  assert.equal(await new CompetitorService(cat).forStartup(U4), null);
  assert.equal(await new BusinessModelService(cat).forStartup(U4), null);
  assert.equal(await new OutcomeService(cat, { listEvents: async () => [] }).forStartup(U4), null);
});

test("competitor service: excludes self, ignores unrelated, classifies by rules", async () => {
  const cat = new MemCatalog([
    rec({ id: U1, name: "A", description: "video streaming for mobile commuters", industry: "Media" }),
    rec({ id: U2, name: "B", description: "video streaming for mobile commuters", industry: "Media", outcome: "SHUT_DOWN", solution: "x" }),
    rec({ id: U3, name: "C", description: "garden gnomes", industry: "Media" }),
  ]);
  const res = await new CompetitorService(cat).forStartup(U1);
  assert.deepEqual(res?.map((c) => c.id), [U2]);
  assert.equal(res?.[0].relationship.type, "INDIRECT", "subject has no solution text, so only the problem overlaps");
  const cat2 = new MemCatalog(cat.rows.map((r) => ({ ...r, solution: "streaming app" })));
  const res2 = await new CompetitorService(cat2).forStartup(U1);
  assert.deepEqual(res2?.map((c) => c.id), [U2]);
  assert.equal(res2?.[0].relationship.type, "HISTORICAL");
});

test("business model service: stored wins, otherwise classified from stored text", async () => {
  const cat = new MemCatalog([
    rec({ id: U1, name: "A", description: "x", businessModelType: "MARKETPLACE" }),
    rec({ id: U2, name: "B", description: "a saas dashboard", businessModel: "B2B SaaS" }),
    rec({ id: U3, name: "C", description: "nothing here" }),
  ]);
  const svc = new BusinessModelService(cat);
  assert.equal((await svc.forStartup(U1))?.basis, "STORED");
  assert.equal((await svc.forStartup(U2))?.primary, "SAAS");
  assert.equal((await svc.forStartup(U3))?.primary, "UNKNOWN");
});

test("outcome service combines stored outcome and events", async () => {
  const cat = new MemCatalog([rec({ id: U1, name: "A", description: "x", outcome: "ACTIVE" })]);
  const svc = new OutcomeService(cat, { listEvents: async () => [{ type: "ACQUISITION", date: "2021-01-01", sourceId: "s" }] });
  const v = await svc.forStartup(U1);
  assert.equal(v?.classification.outcome, "ACQUIRED");
  assert.equal(v?.timeline[0].sourceId, "s");
});

class MemSources implements SourceRepo {
  items: StoredSource[] = [];
  async list(startupId: string) { return this.items.filter((s) => s.startupId === startupId); }
  async add(startupId: string, s: ValidSource) {
    const st: StoredSource = { ...s, id: `s${this.items.length + 1}`, startupId, verificationStatus: "UNVERIFIED" };
    this.items.push(st);
    return st;
  }
}

test("evidence service: add, duplicates, conflicts, no-source note", async () => {
  const cat = new MemCatalog([rec({ id: U1, name: "A", description: "x" })]);
  const repo = new MemSources();
  const svc = new EvidenceService(cat, repo);
  assert.equal((await svc.forStartup(U1))?.note, "No source is recorded for this startup.");
  assert.equal(await svc.forStartup(U4), null);
  const a = await svc.addSource(U1, { url: "https://example.com/a", claimKey: "outcome:SHUT_DOWN", title: "T", publisher: "P" });
  assert.equal(a.status, "created");
  const dup = await svc.addSource(U1, { url: "https://www.example.com/a/?utm_source=z" });
  assert.deepEqual(dup, { status: "duplicate", existingId: "s1" });
  await svc.addSource(U1, { url: "https://other.com/b", claimKey: "outcome:ACQUIRED" });
  const view = await svc.forStartup(U1);
  assert.equal(view?.note, null);
  assert.equal(view?.claimGroups[0].conflicting, true);
  assert.equal(view?.claimGroups[0].claims.length, 2);
  await assert.rejects(() => svc.addSource(U1, { url: "http://10.0.0.1/x" }), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
  await assert.rejects(() => svc.addSource(U4, { url: "https://example.com/z" }), (e: unknown) => e instanceof ServiceError && e.code === "NOT_FOUND");
  assert.equal(repo.items.length, 2);
});

test("request schemas: limits, defaults and stripped keys", () => {
  const s = searchQuerySchema.parse({ q: "  ai  ", page: "2", pageSize: "10", sort: "name_asc", industry: "FINTECH", weights: "x" });
  assert.deepEqual(s, { q: "ai", page: 2, pageSize: 10, sort: "name_asc", industry: "FINTECH" });
  assert.deepEqual(searchQuerySchema.parse({}), { sort: "relevance", page: 1, pageSize: 20 });
  assert.equal(searchQuerySchema.safeParse({ pageSize: "51" }).success, false);
  assert.equal(searchQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(searchQuerySchema.safeParse({ industry: "NOPE" }).success, false);
  assert.equal(searchQuerySchema.safeParse({ sort: "random" }).success, false);

  assert.equal(matchRequestSchema.safeParse({ name: "a", description: "x".repeat(5001) }).success, false);
  assert.equal(matchRequestSchema.safeParse({ name: "a", description: "short" }).success, false);
  assert.equal(matchRequestSchema.safeParse({ name: "a", description: "a valid description" }).success, true);

  assert.equal(compareRequestSchema.safeParse({ ids: [U1] }).success, false);
  assert.equal(compareRequestSchema.safeParse({ ids: [U1, "bad"] }).success, false);
  assert.equal(compareRequestSchema.safeParse({ ids: [U1, U2, U3, U4, U1, U2, U3] }).success, false);
  assert.deepEqual(compareRequestSchema.parse({ ids: [U1, U2] }), { ids: [U1, U2], save: false });
  assert.equal(compareRequestSchema.safeParse({ ids: [U1, U2], save: "yes" }).success, false);
  assert.equal(competitorsRequestSchema.parse({ startupId: U1 }).limit, 20);
  assert.equal(historyQuerySchema.parse({}).limit, 20);
  assert.equal(historyQuerySchema.safeParse({ limit: "51" }).success, false);
  assert.equal(suggestionsQuerySchema.safeParse({ q: "a" }).success, false);
  assert.equal(suggestionsQuerySchema.parse({ q: "ab" }).limit, 8);
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test("intelligence modules import only relative .ts files and no prisma, next or alias", () => {
  const dir = new URL("../../src/lib/intelligence", import.meta.url).pathname;
  const files = walk(dir).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length >= 15);
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
      const spec = m[1];
      assert.ok(spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("node:"), `${f}: ${spec}`);
      if (spec.startsWith(".")) assert.ok(spec.endsWith(".ts"), `${f}: ${spec}`);
      assert.doesNotMatch(spec, /prisma|^next|^@\//);
    }
    assert.doesNotMatch(src, /\benum\s+\w+\s*\{/, `${f} uses enum`);
    assert.doesNotMatch(src, /process\.env/, `${f} reads env directly`);
    assert.doesNotMatch(src, /\bas any\b/, `${f} uses as any`);
  }
});

test("package.json gained no dependencies", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  for (const bad of ["zod", "openai", "pgvector", "@xenova/transformers"]) {
    assert.equal(bad in (pkg.dependencies ?? {}), false, bad);
  }
});
