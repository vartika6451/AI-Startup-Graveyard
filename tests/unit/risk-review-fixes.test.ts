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

// Partial input: missing data must never silently lower risk.

test("partial input: absent optional fields count as unknown, the score is not the sum of provided fields only", () => {
  // BASE 20 + GROWING 0 + 7 absent inputs at (60 - 20) / 8 = 5 each = 55. Before the fix this was 20.
  const m = marketScore({ stage: f("GROWING") });
  assert.equal(m.score, 55);
  assert.equal(m.dataCompleteness, 0.125);
  const u = m.indicators.find((i) => i.code === "UNKNOWN_INPUT")!;
  assert.equal(u.points, 35);
  assert.equal(u.origin, "INFERRED");
});

test("partial input: adding an unfavourable field never lowers the score", () => {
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
});

test("partial input: omitting a favourable field never lowers the score, in every scored dimension of the fixture", () => {
  const full = noHistoryInput();
  const before = scoreInput(full);
  for (const [section, field] of [["market", "validatedDemand"], ["market", "marketGrowthPct"], ["businessModel", "revenueModelClear"], ["execution", "hasTechnicalLead"], ["product", "problemGenuine"]] as const) {
    const copy = structuredClone(full) as unknown as Record<string, Record<string, unknown>>;
    delete copy[section][field];
    const after = scoreInput(copy as unknown as RiskInput);
    assert.ok(after.overallScore >= before.overallScore, `${section}.${field}: ${after.overallScore} < ${before.overallScore}`);
    assert.ok(after.completeness <= before.completeness, `${section}.${field} completeness`);
  }
});

test("partial input: a dimension with only its baseline lands on the unknown prior and a nearly empty dimension stays near it", () => {
  const dimensions = scoreInput({ ...base(), market: { stage: f("GROWING") }, product: { valueClarity: f(0.5) } });
  // product: BASE 20 plus clarity 0.5 (0 points at 0.5) and 5 absent inputs at (60 - 20) / 6, which is 33.3
  assert.ok(dim(dimensions, "PRODUCT").score! >= 50);
  assert.ok(dim(dimensions, "MARKET").score! >= 50);
  // Unknown dimensions still take the prior at full weight.
  assert.equal(dim(dimensions, "FINANCIAL").effectiveScore, 60);
});

test("partial input: the unknown share lowers data completeness and confidence, and creates no signal of its own", () => {
  const sparse = scoreInput({ ...base(), market: { stage: f("GROWING") } });
  const rich = scoreInput(noHistoryInput());
  assert.ok(dim(sparse, "MARKET").dataCompleteness < dim(rich, "MARKET").dataCompleteness);
  assert.ok(dim(sparse, "MARKET").confidence < dim(rich, "MARKET").confidence);
  assert.equal(detectSignals(sparse, "k").some((s) => s.code === "UNKNOWN_INPUT"), false);
});

test("partial input: the unknown share exists exactly when inputs are missing", () => {
  const r = scoreInput(fullInput());
  for (const d of r.dimensions) {
    // Financial is excluded: its runway points (65 here) already exceed the prior, so the neutral share is 0.
    if (d.dimension === "FINANCIAL") continue;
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
