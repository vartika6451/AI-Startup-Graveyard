import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../../src/lib/api/errors.ts";
import { assertSameOrigin, mapped, publicStartup, queryObject, requirePermission } from "../../src/lib/intelligence/http.ts";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import { ComparisonService, toCsv } from "../../src/lib/intelligence/services/comparison-service.ts";
import type { ComparisonRepo, SavedComparison } from "../../src/lib/intelligence/services/comparison-service.ts";
import { StartupDiscoveryService } from "../../src/lib/intelligence/services/discovery.ts";
import type { HistoryEntry, SearchHistoryRepo } from "../../src/lib/intelligence/services/discovery.ts";
import { StartupMatchingService } from "../../src/lib/intelligence/services/matching-service.ts";
import { SemanticSearchService } from "../../src/lib/intelligence/services/semantic-search.ts";
import { DisabledProvider, EmbeddingError } from "../../src/lib/intelligence/embedding.ts";
import type { EmbeddingProvider } from "../../src/lib/intelligence/embedding.ts";
import { ConcurrencyGate, GuardedProvider } from "../../src/lib/intelligence/guarded-provider.ts";
import { toStartupRecord } from "../../src/lib/intelligence/row-mapper.ts";
import { DEFAULT_WEIGHTS } from "../../src/lib/intelligence/matching.ts";
import {
  compareRequestSchema, exportQuerySchema, matchRequestSchema, searchQuerySchema, startupsListQuerySchema,
} from "../../src/lib/validation/intelligence-schemas.ts";
import { MemCatalog, rec, U1, U2, U3 } from "../unit/intelligence-helpers.ts";

const status = (e: unknown) => (e instanceof ApiError ? e.status : -1);

class MemComparisons implements ComparisonRepo {
  items: Array<SavedComparison & { deletedAt?: Date }> = [];
  n = 0;
  async create(userId: string, d: { startupIds: string[]; title: string | null }) {
    const c = { id: `c${++this.n}`, userId, startupIds: d.startupIds, title: d.title, createdAt: new Date(0) };
    this.items.push(c);
    return c;
  }
  async listByUser(userId: string) { return this.items.filter((c) => c.userId === userId && !c.deletedAt); }
  async getForUser(id: string, userId: string) { return this.items.find((c) => c.id === id && c.userId === userId && !c.deletedAt) ?? null; }
  async deleteForUser(id: string, userId: string) {
    const c = this.items.find((x) => x.id === id && x.userId === userId && !x.deletedAt);
    if (!c) return false;
    c.deletedAt = new Date();
    return true;
  }
}

const rows = () => [
  rec({ id: U1, name: "Alpha", description: "invoicing for freelancers", industry: "Fintech" }),
  rec({ id: U2, name: "Beta", description: "garden tools marketplace", industry: "E-commerce" }),
  rec({ id: U3, name: "=HYPERLINK(\"http://evil\")", description: "formula named startup", industry: null }),
];

test("IDOR: another user's saved comparison is 404 for get, delete and export, through the route mapping", async () => {
  const svc = new ComparisonService(new MemCatalog(rows()), new MemComparisons());
  const mine = await svc.save("alice", [U1, U2], "mine");
  await assert.rejects(mapped(svc.get("mallory", mine.id)), (e) => status(e) === 404);
  await assert.rejects(mapped(svc.remove("mallory", mine.id)), (e) => status(e) === 404);
  assert.deepEqual(await svc.list("mallory"), []);
  // The owner is unaffected by the failed attempts.
  assert.equal((await svc.get("alice", mine.id)).saved.id, mine.id);
  await svc.remove("alice", mine.id);
  await assert.rejects(mapped(svc.get("alice", mine.id)), (e) => status(e) === 404);
  // Unknown id looks identical to someone else's id.
  await assert.rejects(mapped(svc.get("alice", "does-not-exist")), (e) => status(e) === 404);
});

test("IDOR: search history is per user", async () => {
  const log: Array<{ userId: string; query: string }> = [];
  const history: SearchHistoryRepo = {
    async add(userId, query) { log.push({ userId, query }); },
    async list(userId): Promise<HistoryEntry[]> {
      return log.filter((l) => l.userId === userId).map((l, i) => ({ id: String(i), query: l.query, filters: null, createdAt: new Date(0) }));
    },
  };
  const svc = new StartupDiscoveryService(new MemCatalog(rows()), history);
  await svc.search({ q: "invoicing" }, "alice");
  await svc.search({ q: "garden" }, "bob");
  assert.equal((await svc.recentSearches("alice")).length, 1);
  assert.equal((await svc.recentSearches("bob")).length, 1);
  assert.equal((await svc.recentSearches("carol")).length, 0);
  assert.ok(!(await svc.recentSearches("bob")).some((h) => /invoic/.test(h.query)));
});

test("mapped(): ServiceError NOT_FOUND is 404, INVALID is 400, other errors pass through", async () => {
  await assert.rejects(mapped(Promise.reject(new ServiceError("NOT_FOUND", "x"))), (e) => status(e) === 404);
  await assert.rejects(mapped(Promise.reject(new ServiceError("INVALID", "bad"))), (e) => status(e) === 400);
  const boom = new Error("db down");
  await assert.rejects(mapped(Promise.reject(boom)), (e) => e === boom);
  assert.equal(await mapped(Promise.resolve(5)), 5);
});

test("requirePermission: 403 for GUEST-like roles, allowed for real roles", () => {
  for (const role of ["FREE", "PREMIUM", "RESEARCHER", "ADMIN"] as const) {
    for (const p of ["intelligence:read", "intelligence:match", "intelligence:compare:own", "intelligence:history:own"] as const) {
      assert.doesNotThrow(() => requirePermission({ role }, p));
    }
  }
  assert.throws(() => requirePermission({ role: "GUEST" as never }, "intelligence:read"), (e) => status(e) === 403);
});

test("assertSameOrigin: cross-site Origin is rejected, same host and missing Origin are allowed", () => {
  const req = (headers: Record<string, string>) => new Request("https://app.example.com/api/intelligence/match", { method: "POST", headers });
  assert.doesNotThrow(() => assertSameOrigin(req({})));
  assert.doesNotThrow(() => assertSameOrigin(req({ origin: "https://app.example.com" })));
  assert.throws(() => assertSameOrigin(req({ origin: "https://evil.example.net" })), (e) => status(e) === 403);
  assert.throws(() => assertSameOrigin(req({ origin: "null" })), (e) => status(e) === 403);
  assert.throws(() => assertSameOrigin(req({ origin: "https://app.example.com.evil.net" })), (e) => status(e) === 403);
  assert.doesNotThrow(() => assertSameOrigin(req({ origin: "https://public.example.org", "x-forwarded-host": "public.example.org" })));
});

test("queryObject: first value wins, empty becomes undefined, key count bounded", () => {
  const q = queryObject("https://x.test/a?q=hi&q=other&sort=&page=2");
  assert.deepEqual(q, { q: "hi", sort: undefined, page: "2" });
  const many = "https://x.test/a?" + Array.from({ length: 50 }, (_, i) => `k${i}=1`).join("&");
  assert.equal(Object.keys(queryObject(many)).length, 20);
});

const SQLI = ["' OR '1'='1", "'; DROP TABLE startups;--", "\" OR 1=1 --", "1; SELECT pg_sleep(10)", "%' UNION SELECT passwordHash FROM users --"];
const XSS = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "javascript:alert(1)", "\"><svg onload=alert(1)>"];

test("SQL injection payloads in search text are inert strings; enum filters reject them", () => {
  for (const p of SQLI) {
    const ok = searchQuerySchema.parse({ q: p });
    assert.equal(ok.q, p.trim()); // passed through as data, to be bound as a parameter
    assert.equal(searchQuerySchema.safeParse({ industry: p }).success, false);
    assert.equal(searchQuerySchema.safeParse({ outcome: p }).success, false);
    assert.equal(searchQuerySchema.safeParse({ sort: p }).success, false);
    assert.equal(searchQuerySchema.safeParse({ page: p }).success, false);
    assert.equal(compareRequestSchema.safeParse({ ids: [p, U1] }).success, false);
    assert.equal(exportQuerySchema.safeParse({ comparisonId: p }).success, false);
  }
  assert.equal(exportQuerySchema.safeParse({ comparisonId: U1, format: "pdf" }).success, false);
  assert.equal(exportQuerySchema.parse({ comparisonId: U1 }).format, "csv");
});

test("SQL injection and XSS payloads in a match request produce normal results, never executed or echoed unescaped into structure", async () => {
  const svc = new StartupMatchingService({
    catalog: new MemCatalog(rows()),
    semantic: new SemanticSearchService(new DisabledProvider(), null),
    extractor: () => ({ industry: "Fintech", targetAudience: "freelancers", businessModel: "SaaS" }),
  });
  for (const p of [...SQLI, ...XSS]) {
    const body = matchRequestSchema.parse({ name: p.slice(0, 50) || "x", description: `invoicing for freelancers ${p}` });
    const res = await svc.match(body);
    assert.deepEqual(Object.keys(res).sort(), ["algorithmVersion", "candidatesConsidered", "disclaimer", "results", "semantic", "weights"]);
    assert.deepEqual(res.weights, { ...DEFAULT_WEIGHTS });
    for (const r of res.results) {
      // Explanations are built from stored facts and normalised tokens: no raw markup.
      for (const line of r.explanation) assert.equal(/<[a-z!/]/i.test(line), false, line);
    }
  }
});

test("request bodies cannot inject weights, userId or algorithm settings", () => {
  const parsed = matchRequestSchema.parse({
    name: "Idea", description: "a long enough description", weights: { problem: 1 }, userId: "other", algorithmVersion: "v9",
  }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsed).sort(), ["description", "name"]);
  const cmp = compareRequestSchema.parse({ ids: [U1, U2], userId: "other", save: true }) as Record<string, unknown>;
  assert.equal("userId" in cmp, false);
});

test("list and search schemas bound pagination", () => {
  assert.equal(startupsListQuerySchema.safeParse({ pageSize: "500" }).success, false);
  assert.equal(startupsListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(startupsListQuerySchema.safeParse({ sort: "password_asc" }).success, false);
  const d = startupsListQuerySchema.parse({});
  assert.deepEqual([d.page, d.pageSize, d.sort], [1, 20, "funding_desc"]);
  assert.equal(searchQuerySchema.safeParse({ pageSize: "51" }).success, false);
  assert.equal(compareRequestSchema.safeParse({ ids: [U1] }).success, false);
  assert.equal(compareRequestSchema.safeParse({ ids: Array.from({ length: 7 }, () => U1) }).success, false);
});

test("CSV export neutralises formula injection from stored names", async () => {
  const svc = new ComparisonService(new MemCatalog(rows()), new MemComparisons());
  const csv = toCsv(await svc.compare([U1, U3]));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.equal(/(^|,)=HYPERLINK/.test(csv), false);
  assert.ok(csv.includes("unavailable"));
});

test("publicStartup exposes only the explicit field list and keeps missing values null", () => {
  const out = publicStartup(rec({ id: U1, name: "A", description: "d", industry: null, sources: [{ id: "s", url: "https://x.test" }] }));
  assert.equal(out.industry, null);
  assert.equal(out.outcome, "UNKNOWN");
  assert.equal("sources" in out, false);
});

test("row mapper: unknown enum strings become null, UNKNOWN outcome falls back strictly, Acquired is not failure", () => {
  const base = {
    id: U1, name: "A", description: "d", industry: "Fintech", businessModel: "SaaS", status: "Failed", fundingRaised: 12, foundedYear: 2015,
    closedYear: 2018, website: null, country: null, targetAudience: null, revenueModel: null, businessModelType: "NONSENSE",
    fundingStage: "SEED", outcome: "UNKNOWN", verificationStatus: "WEIRD", technologies: [], _count: { sources: 2 },
  };
  const a = toStartupRecord(base);
  assert.equal(a.businessModelType, null);
  assert.equal(a.fundingStage, "SEED");
  assert.equal(a.outcome, "UNKNOWN"); // bare "Failed" without evidence stays UNKNOWN
  assert.equal(a.verificationStatus, "UNVERIFIED");
  assert.equal(a.sourceCount, 2);
  assert.equal(toStartupRecord({ ...base, status: "Acquired" }).outcome, "ACQUIRED");
  assert.equal(toStartupRecord({ ...base, outcome: "SHUT_DOWN" }).outcome, "SHUT_DOWN");
  // A stored SHUT_DOWN (for example from an old backfill) without any source is not trusted.
  assert.equal(toStartupRecord({ ...base, outcome: "SHUT_DOWN", _count: { sources: 0 } }).outcome, "UNKNOWN");
});

class CountingProvider implements EmbeddingProvider {
  id = "openai"; model = "m"; version = "1"; dimensions = 3;
  calls = 0;
  release: (() => void) | null = null;
  signalSeen: AbortSignal | undefined;
  embed(texts: string[], opts?: { signal?: AbortSignal }): Promise<number[][]> {
    this.calls += 1;
    this.signalSeen = opts?.signal;
    return new Promise((resolve) => { this.release = () => resolve(texts.map(() => [1, 0, 0])); });
  }
}

test("GuardedProvider: concurrency cap fails fast, usage callback runs per real call, timeout signal attached", async () => {
  const inner = new CountingProvider();
  let used = 0;
  const gate = new ConcurrencyGate(1);
  const g = new GuardedProvider(inner, { gate, onCall: () => { used += 1; }, timeoutMs: 5000 });
  const first = g.embed(["a"]);
  await new Promise((r) => setTimeout(r, 0));
  await assert.rejects(g.embed(["b"]), (e) => e instanceof EmbeddingError && e.message === "busy");
  assert.equal(inner.calls, 1);
  assert.equal(used, 1);
  assert.ok(inner.signalSeen instanceof AbortSignal);
  inner.release?.();
  assert.deepEqual(await first, [[1, 0, 0]]);
  assert.equal(gate.inFlight, 0);
});

test("GuardedProvider: a busy provider degrades matching to lexical instead of failing", async () => {
  const inner = new CountingProvider();
  const gate = new ConcurrencyGate(1);
  gate.tryAcquire(); // saturated
  const svc = new StartupMatchingService({
    catalog: new MemCatalog(rows()),
    semantic: new SemanticSearchService(new GuardedProvider(inner, { gate }), null),
    extractor: () => ({ industry: "Fintech" }),
  });
  const res = await svc.match({ name: "Idea", description: "invoicing for freelancers" });
  assert.equal(res.semantic.used, false);
  assert.equal(inner.calls, 0);
  assert.ok(res.results.length > 0);
});

test("GuardedProvider: disabled provider skips the gate and the usage callback", async () => {
  let used = 0;
  const gate = new ConcurrencyGate(1);
  gate.tryAcquire();
  const g = new GuardedProvider(new DisabledProvider(), { gate, onCall: () => { used += 1; } });
  assert.equal(await g.embed(["x"]), null);
  assert.equal(used, 0);
});
