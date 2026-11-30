import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveConfig } from "../../src/lib/risk/config.ts";
import { parseEnv } from "../../src/lib/env.ts";
import { detectSignals } from "../../src/lib/risk/signals.ts";
import { scoreInput } from "../../src/lib/risk/scoring.ts";
import { MAX_SCENARIOS_PER_ASSESSMENT, RiskAssessmentService } from "../../src/lib/risk/services/risk-assessment-service.ts";
import type { RiskInput } from "../../src/lib/risk/input.ts";
import { MemAssessments, MemScenarios, MemSignals, f, fullInput, noHistoryInput } from "./risk-helpers.ts";

const dim = (r: ReturnType<typeof scoreInput>, d: string) => r.dimensions.find((x) => x.dimension === d)!;
const base = (): RiskInput => ({ ideaName: "x", ideaText: "y" });
const marketScore = (m: NonNullable<RiskInput["market"]>) => dim(scoreInput({ ...base(), market: m }), "MARKET");

function svc(config = resolveConfig()) {
  const signals = new MemSignals();
  const assessments = new MemAssessments(signals);
  let n = 0;
  let t = 0;
  const service = new RiskAssessmentService({
    assessments, signals, scenarios: new MemScenarios(), config,
    newId: () => `id-${++n}`,
    now: () => new Date(Date.UTC(2026, 8, 1, 0, 0, ++t)),
  });
  return { service, signals, assessments };
}

// Partial input: missing data must never silently lower risk. An absent input is assumed worst case.

test("partial input: each absent input is counted at its worst case, not as safe and not as an average", () => {
  // BASE 20 + GROWING 0 + worst case of 7 absent inputs: growth 15, size 20, demand 25, saturation 20, barriers 15, changing needs 10, window 15 = 120, so 140, clamped to 100.
  const m = marketScore({ stage: f("GROWING") });
  assert.equal(m.score, 100);
  assert.equal(m.dataCompleteness, 0.125);
  const u = m.indicators.find((i) => i.code === "UNKNOWN_INPUT")!;
  assert.equal(u.points, 120);
  assert.equal(u.origin, "INFERRED");
  assert.match(u.label, /unknown inputs assumed worst case/);
  // With favourable values supplied for all but two inputs the arithmetic is visible without clamping:
  // 20 + 0 (GROWING) - 10 (growth 30) - 10 (demand) + 0 (saturation 0) + 0 (barriers 0) + 0 (changing false)
  // + 0 (window 36) = 0, plus absent size 20 = 20.
  const part = marketScore({ stage: f("GROWING"), marketGrowthPct: f(30), validatedDemand: f(true), saturation: f(0), barriersLevel: f(0), changingNeeds: f(false), timingWindowMonths: f(36) });
  assert.equal(part.score, 20);
  assert.equal(part.indicators.find((i) => i.code === "UNKNOWN_INPUT")!.points, 20);
});

test("partial input: the README example. Saturation 0.8 withheld no longer lowers the score", () => {
  const market = { stage: f("GROWING"), validatedDemand: f(true), barriersLevel: f(0.6), marketGrowthPct: f(3), marketSizeUsd: f(5e7), timingWindowMonths: f(30), changingNeeds: f(false) };
  const withSat = marketScore({ ...market, saturation: f(0.8) }).score!;
  const without = marketScore(market).score!;
  // 20 + 0 - 10 + 9 + 0 + 8 + 0 + 16 = 43 with saturation. Without it the worst case 20 is added: 47.
  assert.equal(withSat, 43);
  assert.equal(without, 47);
});

test("partial input: adding an unfavourable field never lowers the score, a favourable one can", () => {
  const steps: Array<NonNullable<RiskInput["market"]>> = [
    { stage: f("GROWING") },
    { stage: f("GROWING"), validatedDemand: f(false) },
    { stage: f("GROWING"), validatedDemand: f(false), saturation: f(0.9) },
    { stage: f("GROWING"), validatedDemand: f(false), saturation: f(0.9), barriersLevel: f(1) },
  ];
  let prev = -1;
  for (const s of steps) {
    const score = marketScore(s).score!;
    assert.ok(score >= prev, `${score} < ${prev}`);
    prev = score;
  }
  // Supplying a favourable value is real information and replaces the worst case: 100 -> 20 + 0 + 0 + 20 (size) ... below 100.
  assert.ok(marketScore({ stage: f("GROWING"), validatedDemand: f(true), saturation: f(0), barriersLevel: f(0), marketGrowthPct: f(30), marketSizeUsd: f(5e8), changingNeeds: f(false), timingWindowMonths: f(36) }).score! < 100);
});

// Property: omitting one input never produces a lower score than providing it with any value.
// Candidate values cover booleans, enums, fractions and each numeric threshold on both sides.
const FRACTIONS = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1];
const CANDIDATES: Record<string, Record<string, unknown[]>> = {
  market: {
    stage: ["EMERGING", "GROWING", "MATURE", "DECLINING"], marketGrowthPct: [-50, -1, 0, 1, 2, 3, 10, 20, 21, 80],
    marketSizeUsd: [0, 1e5, 9.9e5, 1e6, 5e7, 9.9e7, 1e8, 1e10], validatedDemand: [true, false], saturation: FRACTIONS,
    barriersLevel: FRACTIONS, changingNeeds: [true, false], timingWindowMonths: [0, 6, 11, 12, 18, 23, 24, 60],
  },
  product: {
    problemGenuine: [true, false], valueClarity: FRACTIONS, pmfEvidence: ["NONE", "WEAK", "MODERATE", "STRONG"],
    differentiation: FRACTIONS, switchingLikelihood: FRACTIONS, immatureTechDependence: [true, false],
  },
  businessModel: {
    ltvCacRatio: [0, 0.5, 0.99, 1, 2, 2.99, 3, 8], grossMarginPct: [-10, 0, 19, 20, 35, 49, 50, 90],
    revenueModelClear: [true, false], monthlyRetentionPct: [0, 50, 79, 80, 85, 89, 90, 99],
  },
  competition: {
    competitorCount: [0, 1, 3, 4, 10, 11, 50], incumbentDominance: FRACTIONS, directCompetitorCount: [0, 1, 2, 3, 9],
    indirectCompetitorCount: [0, 4, 5, 20], substituteCount: [0, 1, 2, 3, 9], leaderStrength: FRACTIONS,
    pricingPressure: FRACTIONS, defensibility: FRACTIONS, newEntrantsPerYear: [0, 1, 2, 3, 9],
  },
  financial: {
    monthlyRevenue: [0, 1000, 10000, 5e5], monthlyRevenueGrowthPct: [-20, -1, 0, 4, 5, 14, 15, 60], profitable: [true, false],
    fundingDependency: FRACTIONS, debt: [0, 1, 119999, 120000, 5e6], topCustomerSharePct: [0, 20, 30, 31, 50, 51, 100],
    cac: [1, 100, 5000, 1e6], ltv: [1, 100, 5000, 1e6],
  },
  execution: {
    teamSize: [1, 2, 3, 10], teamExperienceYears: [0, 1, 2, 4, 5, 20], hasTechnicalLead: [true, false],
    plannedLaunchMonths: [0, 6, 12, 13, 18, 19, 40], hiringDifficulty: FRACTIONS, operationalComplexity: FRACTIONS,
    keyPersonDependency: FRACTIONS, scalingReadiness: FRACTIONS, bottleneckCount: [0, 1, 2, 3, 9],
  },
  technology: {
    maturity: ["EXPERIMENTAL", "EMERGING", "ESTABLISHED"], infraScalability: FRACTIONS, vendorDependency: FRACTIONS,
    techDebtLevel: FRACTIONS, securityExposure: FRACTIONS, aiModelDependency: FRACTIONS, ipConcern: [true, false], obsolescenceRisk: FRACTIONS,
  },
  regulatory: {
    regulatedSector: [true, false], licensesRequired: [0, 1, 2, 3, 10], dataSensitivity: ["NONE", "PERSONAL", "SENSITIVE"],
    countriesPlanned: [1, 2, 3, 6, 20], macroExposure: FRACTIONS, supplyChainExposure: FRACTIONS, politicalExposure: FRACTIONS,
  },
};
const SECTION_DIMENSION: Record<string, string> = {
  market: "MARKET", product: "PRODUCT", businessModel: "BUSINESS_MODEL", competition: "COMPETITION",
  financial: "FINANCIAL", execution: "EXECUTION", technology: "TECHNOLOGY", regulatory: "REGULATORY",
};
// Anchor inputs keep the dimension scored when the tested input is omitted. Financial needs both runway inputs.
const ANCHORS: Record<string, Record<string, unknown>[]> = {
  market: [{ stage: "GROWING" }, { validatedDemand: true }],
  product: [{ pmfEvidence: "MODERATE" }, { valueClarity: 0.6 }],
  businessModel: [{ grossMarginPct: 40 }, { ltvCacRatio: 2 }],
  competition: [{ competitorCount: 5 }, { incumbentDominance: 0.5 }],
  financial: [{ cashOnHand: 120000, monthlyBurn: 20000 }],
  execution: [{ teamSize: 3 }, { hasTechnicalLead: true }],
  technology: [{ maturity: "EMERGING" }, { vendorDependency: 0.4 }],
  regulatory: [{ licensesRequired: 1 }, { dataSensitivity: "PERSONAL" }],
};
const wrap = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));

test("property: for every input of all eight dimensions, omitting it never scores lower than providing it with any candidate value", () => {
  assert.deepEqual(Object.keys(CANDIDATES).sort(), Object.keys(SECTION_DIMENSION).sort());
  let checked = 0;
  for (const [section, fields] of Object.entries(CANDIDATES)) {
    const dimension = SECTION_DIMENSION[section];
    for (const [field, values] of Object.entries(fields)) {
      const anchors = ANCHORS[section].filter((a) => !(field in a));
      const contexts: Array<Record<string, unknown>> = [
        // sparse: only the anchor
        anchors[0],
        // rich: anchor plus a mix of other inputs from the full fixture
        { ...anchors[0], ...Object.fromEntries(Object.entries(((noHistoryInput() as unknown) as Record<string, Record<string, { value: unknown }>>)[section]).map(([k, v]) => [k, v.value]).filter(([k]) => k !== field)) },
      ];
      for (const ctx of contexts) {
        const omitted = scoreInput({ ...base(), [section]: wrap(ctx) } as RiskInput);
        const omittedScore = dim(omitted, dimension).score;
        assert.notEqual(omittedScore, null, `${section}.${field} omitted dimension must stay scored`);
        for (const v of values) {
          const provided = scoreInput({ ...base(), [section]: wrap({ ...ctx, [field]: v }) } as RiskInput);
          const providedScore = dim(provided, dimension).score;
          assert.notEqual(providedScore, null, `${section}.${field}=${String(v)}`);
          assert.ok(omittedScore! >= providedScore!, `${section}.${field}=${String(v)}: omitted ${omittedScore} < provided ${providedScore}`);
          // the dimension score is the only thing that changes in the overall, and the overall follows it
          assert.ok(omitted.overallScore >= provided.overallScore, `${section}.${field}=${String(v)} overall`);
          assert.ok(omitted.completeness <= provided.completeness, `${section}.${field}=${String(v)} completeness`);
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 700, `checked ${checked}`);
});

test("property: the candidate table covers every input a scorer reads", () => {
  // Every path a scorer reports as missing for an anchor-only input must be a tested field, or a documented required input.
  const required = new Set(["financial.cashOnHand", "financial.monthlyBurn"]);
  for (const [section, anchors] of Object.entries(ANCHORS)) {
    const d = dim(scoreInput({ ...base(), [section]: wrap(anchors[0]) } as RiskInput), SECTION_DIMENSION[section]);
    for (const path of d.missingInputs) {
      const [sec, fld] = path.split(".");
      assert.ok(required.has(path) || fld in (CANDIDATES[sec] ?? {}), `${path} has no candidate values`);
    }
  }
});

test("documented discontinuity: supplying the first input of an empty dimension can raise the score, and omitting cash or burn drops financial to the prior", () => {
  // An empty dimension is unknown and takes the prior (60). One input makes it scored with the rest at worst case.
  const empty = scoreInput(base());
  assert.equal(dim(empty, "REGULATORY").score, null);
  assert.equal(dim(empty, "REGULATORY").effectiveScore, 60);
  const one = scoreInput({ ...base(), regulatory: { licensesRequired: f(0) } });
  // 10 + 0 + worst case of 6 absent inputs (40 + 20 + 15 + 10 + 10 + 10 = 105) = 115, clamped to 100
  assert.equal(dim(one, "REGULATORY").score, 100);
  // Financial is scored only when cash and burn are both given. Without either it is unknown at the prior.
  const fin = scoreInput({ ...base(), financial: { cashOnHand: f(1e7), monthlyBurn: f(1000) } });
  assert.equal(dim(fin, "FINANCIAL").score, 80);
  const noCash = scoreInput({ ...base(), financial: { monthlyBurn: f(1000) } });
  assert.equal(dim(noCash, "FINANCIAL").score, null);
  assert.equal(dim(noCash, "FINANCIAL").effectiveScore, 60);
});

test("partial input: the unknown input indicator lowers data completeness and confidence, and creates no signal of its own", () => {
  const sparse = scoreInput({ ...base(), market: { stage: f("GROWING") } });
  const rich = scoreInput(noHistoryInput());
  assert.ok(dim(sparse, "MARKET").dataCompleteness < dim(rich, "MARKET").dataCompleteness);
  assert.ok(dim(sparse, "MARKET").confidence < dim(rich, "MARKET").confidence);
  assert.equal(detectSignals(sparse, "k").some((s) => s.code === "UNKNOWN_INPUT"), false);
});

test("partial input: the unknown share exists exactly when inputs are missing", () => {
  const r = scoreInput(fullInput());
  for (const d of r.dimensions) {
    assert.equal(d.indicators.some((i) => i.code === "UNKNOWN_INPUT"), d.missingInputs.length > 0, d.dimension);
  }
  const complete = scoreInput({ ...base(), market: { stage: f("GROWING"), marketGrowthPct: f(10), marketSizeUsd: f(5e8), validatedDemand: f(true), saturation: f(0.2), barriersLevel: f(0.1), changingNeeds: f(false), timingWindowMonths: f(36) } });
  assert.equal(dim(complete, "MARKET").missingInputs.length, 0);
  assert.equal(dim(complete, "MARKET").indicators.some((i) => i.code === "UNKNOWN_INPUT"), false);
});

// Service semantics after the review.

test("assess stores the assessment and its signals together and returns what was stored", async () => {
  const { service, signals, assessments } = svc();
  const r = await service.assess("alice", noHistoryInput());
  assert.equal(assessments.rows.length, 1);
  assert.ok(r.signals.length > 0);
  assert.equal(signals.rows.length, r.signals.length);
  assert.ok(signals.rows.every((s) => s.assessmentId === r.assessment.id));
});

test("a repository failure leaves neither an assessment nor signals behind", async () => {
  const signals = new MemSignals();
  const inner = new MemAssessments(signals);
  const failing = {
    ...inner,
    insert: async () => {
      throw new Error("db down");
    },
    get: inner.get.bind(inner),
    list: inner.list.bind(inner),
  };
  const service = new RiskAssessmentService({ assessments: failing, signals, scenarios: new MemScenarios() });
  await assert.rejects(service.assess("alice", noHistoryInput()), /db down/);
  assert.equal(inner.rows.length, 0);
  assert.equal(signals.rows.length, 0);
});

test("concurrent assessments of one idea do not create duplicate open signals", async () => {
  const { service, signals } = svc();
  const [a, b] = await Promise.all([service.assess("alice", noHistoryInput()), service.assess("alice", noHistoryInput())]);
  const keys = signals.rows.map((s) => s.dedupeKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(a.signals.length + b.signals.length, keys.length);
});

test("an open signal from an earlier run is still listed for the newest assessment, with its own assessmentId", async () => {
  const { service } = svc();
  const first = await service.assess("alice", noHistoryInput());
  const second = await service.assess("alice", noHistoryInput());
  assert.equal(second.signals.length, 0);
  const listed = await service.listSignals("alice", second.assessment.id);
  assert.equal(listed.length, first.signals.length);
  assert.ok(listed.every((s) => s.assessmentId === first.assessment.id));
  // A resolved signal is no longer carried forward.
  const s0 = first.signals[0];
  await service.transitionSignal("alice", s0.id, "DISMISSED");
  assert.equal((await service.listSignals("alice", second.assessment.id)).some((s) => s.id === s0.id), false);
  // Another owner sees nothing.
  assert.deepEqual(await new MemSignals().listByIdea("bob", "k", { openOnly: true }), []);
});

test("scenario baseline uses the config the assessment was stored with, not the current server config", async () => {
  const { service, signals, assessments } = svc();
  const created = await service.assess("alice", noHistoryInput());
  const changed = new RiskAssessmentService({
    assessments, signals, scenarios: new MemScenarios(),
    config: resolveConfig({ unknownPrior: 90, version: "risk-v1-prior90" }),
  });
  const sc = await changed.runScenario("alice", created.assessment.id, { kind: "FUNDING_CUT", amount: 30 });
  assert.ok(!sc.result.refused);
  if (!sc.result.refused) assert.equal(sc.result.baseline.overallScore, created.assessment.result.overallScore);
});

test("scenario cap holds under concurrent requests", async () => {
  const { service } = svc();
  const { assessment } = await service.assess("alice", noHistoryInput());
  const results = await Promise.allSettled(Array.from({ length: MAX_SCENARIOS_PER_ASSESSMENT + 5 }, () => service.runScenario("alice", assessment.id, { kind: "FUNDING_CUT", amount: 10 })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, MAX_SCENARIOS_PER_ASSESSMENT);
  assert.equal((await service.listScenarios("alice", assessment.id)).length, MAX_SCENARIOS_PER_ASSESSMENT);
});

// Behavioural owner scoping on the repository contract. Runs against the in-memory repositories,
// which implement the same interface as the Prisma adapters. The Prisma adapters themselves are
// still only checked by a source-text test and by tests/integration/risk-db.test.ts (needs a database).

test("repository contract: every read and write is scoped to the owner, and dedupe does not cross owners", async () => {
  const { service, signals, assessments } = svc();
  const a = await service.assess("alice", noHistoryInput());
  const b = await service.assess("bob", noHistoryInput());
  // Bob's identical idea is not suppressed by Alice's open signals.
  assert.equal(b.signals.length, a.signals.length);
  assert.equal(await assessments.get("bob", a.assessment.id), null);
  assert.deepEqual(await assessments.list("bob", { limit: 10, ideaKey: a.assessment.ideaKey }).then((r) => r.map((x) => x.id)), [b.assessment.id]);
  assert.equal(await signals.get("bob", a.signals[0].id), null);
  assert.deepEqual(await signals.listByAssessment("bob", a.assessment.id), []);
  assert.equal(await signals.updateStatus("bob", a.signals[0].id, "NEW", "DISMISSED"), false);
  assert.equal((await signals.get("alice", a.signals[0].id))!.status, "NEW");
  const open = await signals.listByIdea("bob", a.assessment.ideaKey, { openOnly: true });
  assert.ok(open.every((s) => s.ownerId === "bob"));
});

// Environment.

test("RISK_LLM_ALLOWED_HOSTS, RISK_LLM_TIMEOUT_MS and RISK_LLM_MAX_CONCURRENT go through env.ts", () => {
  const env = parseEnv({ DATABASE_URL: "postgres://u:p@h/db", RISK_LLM_ALLOWED_HOSTS: "api.example.com", RISK_LLM_TIMEOUT_MS: "5000", RISK_LLM_MAX_CONCURRENT: "3" });
  assert.equal(env.RISK_LLM_ALLOWED_HOSTS, "api.example.com");
  assert.equal(env.RISK_LLM_TIMEOUT_MS, "5000");
  assert.equal(env.RISK_LLM_MAX_CONCURRENT, "3");
  const empty = parseEnv({ DATABASE_URL: "postgres://u:p@h/db", RISK_LLM_ALLOWED_HOSTS: "" });
  assert.equal(empty.RISK_LLM_ALLOWED_HOSTS, undefined);
});
