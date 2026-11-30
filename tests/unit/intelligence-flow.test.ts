import { test } from "node:test";
import assert from "node:assert/strict";
import { StartupDiscoveryService } from "../../src/lib/intelligence/services/discovery.ts";
import { StartupMatchingService } from "../../src/lib/intelligence/services/matching-service.ts";
import { SemanticSearchService } from "../../src/lib/intelligence/services/semantic-search.ts";
import { ComparisonService, toCsv } from "../../src/lib/intelligence/services/comparison-service.ts";
import type { ComparisonRepo, SavedComparison } from "../../src/lib/intelligence/services/comparison-service.ts";
import { OutcomeService } from "../../src/lib/intelligence/services/outcome-service.ts";
import { BusinessModelService } from "../../src/lib/intelligence/services/business-model-service.ts";
import { EvidenceService } from "../../src/lib/intelligence/services/evidence-service.ts";
import type { SourceRepo, StoredSource } from "../../src/lib/intelligence/services/evidence-service.ts";
import { CompetitorService } from "../../src/lib/intelligence/services/competitor-service.ts";
import { LocalHashingProvider } from "../../src/lib/intelligence/embedding.ts";
import { DisabledProvider } from "../../src/lib/intelligence/embedding.ts";
import { searchQuerySchema, matchRequestSchema, compareRequestSchema } from "../../src/lib/validation/intelligence-schemas.ts";
import { MemCatalog, rec, U1, U2, U3, U4 } from "./intelligence-helpers.ts";

// In-process flow over in-memory repositories. This is NOT a browser or HTTP end to end test:
// routes, Prisma adapters and React code are not exercised. Fixture rows are synthetic test
// data and are not real companies.

const fixture = () => new MemCatalog([
  rec({ id: U1, name: "TestCo Billing", description: "invoicing software for freelancers who send invoices to clients", industry: "Fintech", businessModel: "B2B SaaS subscription", outcome: "ACTIVE", foundedYear: 2016, fundingRaised: 10, country: "US", targetAudience: "freelancers" }),
  rec({ id: U2, name: "TestCo Ledger", description: "bookkeeping and invoicing tool for small freelance studios", industry: "Fintech", businessModel: "SaaS", outcome: "SHUT_DOWN", foundedYear: 2012, closedYear: 2016, fundingRaised: 4, country: "US", targetAudience: "freelancers" }),
  rec({ id: U3, name: "TestCo Gardens", description: "garden tool rental marketplace for hobbyists", industry: "E-commerce", businessModel: "Marketplace", outcome: "ACQUIRED", foundedYear: 2014, fundingRaised: 2, country: "DE" }),
  rec({ id: U4, name: "TestCo Bare", description: "invoicing helper", industry: null, businessModel: null }),
]);

class MemComparisons implements ComparisonRepo {
  items: SavedComparison[] = [];
  async create(userId: string, d: { startupIds: string[]; title: string | null }) {
    const c = { id: `c${this.items.length + 1}`, userId, startupIds: d.startupIds, title: d.title, createdAt: new Date(0) };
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

test("flow: search -> submit idea -> similar results -> filter -> details -> compare -> save -> export -> delete", async () => {
  const catalog = fixture();
  const history: Array<{ userId: string; query: string }> = [];
  const discovery = new StartupDiscoveryService(catalog, {
    async add(userId, query) { history.push({ userId, query }); },
    async list(userId) { return history.filter((h) => h.userId === userId).map((h, i) => ({ id: String(i), query: h.query, filters: null, createdAt: new Date(0) })); },
  });

  // 1. Search (validated the way the route does).
  const q = searchQuerySchema.parse({ q: "invoicing", pageSize: "2" });
  const page1 = await discovery.search(q, "alice");
  assert.equal(page1.total, 3);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.totalPages, 2);
  assert.equal((await discovery.search({ ...q, page: 2 }, "alice")).items.length, 1);
  assert.equal((await discovery.recentSearches("alice"))[0].query, "invoicing");

  // 2. Filter by outcome.
  const shut = await discovery.search({ q: "invoicing", outcome: "SHUT_DOWN" });
  assert.deepEqual(shut.items.map((r) => r.id), [U2]);

  // 3. Submit an idea and get similar startups, scored lexically (provider disabled).
  const matcher = new StartupMatchingService({
    catalog,
    semantic: new SemanticSearchService(new DisabledProvider(), null),
    extractor: () => ({ industry: "Fintech", targetAudience: "freelancers", businessModel: "SaaS", revenueModel: "Subscription" }),
  });
  const idea = matchRequestSchema.parse({ name: "FreelanceBooks", description: "invoicing and bookkeeping software for freelancers" });
  const match = await matcher.match(idea, { limit: 5 });
  assert.ok(match.results.length >= 2);
  assert.ok([U1, U2].includes(match.results[0].startupId as string));
  assert.equal(match.results.some((r) => r.startupId === U3), false, "unrelated marketplace must not rank as similar");
  assert.equal(match.semantic.used, false);
  assert.match(match.disclaimer, /does not predict/);
  const sparse = match.results.find((r) => r.startupId === U4);
  if (sparse) assert.ok(sparse.coverage < match.results[0].coverage, "missing data lowers coverage");

  // 4. Details: business model, outcome, evidence (no sources recorded).
  const bm = await new BusinessModelService(catalog).forStartup(U1);
  assert.equal(bm?.basis, "CLASSIFIED");
  const outcome = await new OutcomeService(catalog, { async listEvents() { return []; } }).forStartup(U2);
  assert.equal(outcome?.classification.basis, "STORED");
  const noSources: SourceRepo = { list: async (): Promise<StoredSource[]> => [], add: async () => { throw new Error("read only"); } };
  const evidence = await new EvidenceService(catalog, noSources).forStartup(U2);
  assert.equal(evidence?.note, "No source is recorded for this startup.");
  assert.equal(await new BusinessModelService(catalog).forStartup("00000000-0000-4000-8000-000000000000"), null);

  // 5. Competitors: same industry alone is not enough.
  const comps = await new CompetitorService(catalog).forStartup(U1);
  assert.ok(comps);
  assert.equal(comps.some((c) => c.id === U3), false);
  assert.ok(comps.every((c) => c.relationship.reason.length > 0));

  // 6. Compare, save, list, export, delete.
  const compare = new ComparisonService(catalog, new MemComparisons());
  const body = compareRequestSchema.parse({ ids: [U1, U2, U4], title: "Invoicing", save: true });
  const result = await compare.compare(body.ids);
  assert.equal(result.startups.length, 3);
  const unavailable = result.rows.find((r) => r.field === "industry")?.values;
  assert.equal(unavailable?.[2], null);
  const saved = await compare.save("alice", body.ids, body.title);
  assert.equal((await compare.list("alice")).length, 1);
  assert.equal((await compare.list("bob")).length, 0);
  const csv = toCsv((await compare.get("alice", saved.id)).result);
  assert.ok(csv.split("\r\n")[0].startsWith("field,TestCo Billing"));
  assert.ok(csv.includes("unavailable"));
  await compare.remove("alice", saved.id);
  assert.equal((await compare.list("alice")).length, 0);
});

test("flow: local hashing provider path stays deterministic and flags semantic use", async () => {
  const catalog = fixture();
  const matcher = new StartupMatchingService({
    catalog,
    semantic: new SemanticSearchService(new LocalHashingProvider(64), null),
    extractor: () => ({ industry: "Fintech" }),
  });
  const a = await matcher.match({ name: "Idea", description: "invoicing software for freelancers" });
  const b = await matcher.match({ name: "Idea", description: "invoicing software for freelancers" });
  assert.deepEqual(a, b);
  // No embedding store is configured, so the service must say it fell back to lexical.
  assert.equal(a.semantic.used, false);
  assert.match(a.semantic.reason, /lexical/);
});

test("flow: empty database returns empty, well formed results everywhere", async () => {
  const empty = new MemCatalog([]);
  const search = await new StartupDiscoveryService(empty).search({ q: "anything" });
  assert.deepEqual([search.total, search.items.length, search.totalPages], [0, 0, 0]);
  const m = await new StartupMatchingService({ catalog: empty, semantic: new SemanticSearchService(new DisabledProvider(), null), extractor: () => ({}) })
    .match({ name: "Idea", description: "something that is long enough" });
  assert.deepEqual(m.results, []);
  assert.equal(await new CompetitorService(empty).forStartup(U1), null);
  await assert.rejects(new ComparisonService(empty, new MemComparisons()).compare([U1, U2]));
});
