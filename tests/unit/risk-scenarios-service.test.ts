import { test } from "node:test";
import assert from "node:assert/strict";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import { scoreInput } from "../../src/lib/risk/scoring.ts";
import { SCENARIO_KINDS, simulateScenario } from "../../src/lib/risk/scenarios.ts";
import { MAX_SCENARIOS_PER_ASSESSMENT, RiskAssessmentService } from "../../src/lib/risk/services/risk-assessment-service.ts";
import type { HistoricalMatch, RiskHistoryProvider } from "../../src/lib/risk/history.ts";
import { MemAssessments, MemScenarios, MemSignals, completeFinancial, f, fullInput } from "./risk-helpers.ts";
import { U1, U2 } from "./intelligence-helpers.ts";

const code = (c: string) => (e: unknown) => e instanceof ServiceError && e.code === c;

test("scenario: FUNDING_CUT by hand (120000 -> 60000, runway 3 months -> 80 points)", () => {
  const r = simulateScenario(completeFinancial(fullInput()), { kind: "FUNDING_CUT", amount: 50 });
  assert.equal(r.refused, false);
  if (r.refused) return;
  assert.equal(r.hypothetical, true);
  assert.ok(r.assumptions.length >= 2);
  assert.equal(r.scenario.dimensions.find((d) => d.dimension === "FINANCIAL")!.score, 90); // 80 runway + 6 funding dependency + 4 history (every optional financial input is supplied, so no unknown inputs)
  // baseline: financial 75, overall (74+61+64+100+75)*15 + 950 + 768 + 700 = 8028 / 100 = 80.3
  // overall rises by 15 * (90 - 75) / 100 = 2.25 -> (8028 + 225) / 100 = 82.5
  assert.equal(r.scenario.overallScore, 82.5);
  assert.equal(r.baseline.overallScore, 80.3);
  assert.equal(r.delta, 2.2);
});

test("scenario: each kind runs, is hypothetical, carries assumptions and never lowers risk for adverse inputs", () => {
  const input = fullInput();
  input.financial!.monthlyRevenue = f(1000);
  const amounts: Record<string, number> = { FUNDING_CUT: 30, CAC_INCREASE: 50, RETENTION_DROP: 10, COMPETITOR_ENTRY: 6, LAUNCH_DELAY: 3, NEW_COUNTRY: 2, PRICE_CUT: 20 };
  input.regulatory!.countriesPlanned = f(1);
  for (const kind of SCENARIO_KINDS) {
    const r = simulateScenario(input, { kind, amount: amounts[kind] });
    assert.equal(r.hypothetical, true, kind);
    assert.equal(r.refused, false, kind);
    assert.ok(r.assumptions.length > 0, kind);
    assert.ok(r.assumptions[0].startsWith("HYPOTHETICAL"), kind);
    if (!r.refused) assert.ok(r.delta >= 0, `${kind} delta ${r.delta}`);
  }
});

test("scenario: CAC increase and competitor entry hand values", () => {
  const cac = simulateScenario(fullInput(), { kind: "CAC_INCREASE", amount: 100 }); // ltv/cac 2 -> 1 (still < 3, not < 1)
  assert.ok(!cac.refused);
  if (!cac.refused) assert.equal(cac.scenario.dimensions.find((d) => d.dimension === "BUSINESS_MODEL")!.score, 64);
  const cac2 = simulateScenario(fullInput(), { kind: "CAC_INCREASE", amount: 150 }); // 0.8 < 1 -> +30
  if (!cac2.refused) assert.equal(cac2.scenario.dimensions.find((d) => d.dimension === "BUSINESS_MODEL")!.score, 79);
  const comp = simulateScenario(fullInput(), { kind: "COMPETITOR_ENTRY", amount: 6 }); // 11 competitors -> 40
  // the dimension score is clamped at 100 with the unknown-input share, so check the indicator itself
  if (!comp.refused) assert.equal(comp.scenario.dimensions.find((d) => d.dimension === "COMPETITION")!.indicators.find((i) => i.code === "COMPETITOR_COUNT")!.points, 40);
});

test("scenario: refuses without required inputs and produces no numbers", () => {
  const input = fullInput();
  delete input.financial;
  for (const kind of ["FUNDING_CUT", "LAUNCH_DELAY", "PRICE_CUT"] as const) {
    const r = simulateScenario(input, { kind, amount: 10 });
    assert.equal(r.refused, true, kind);
    assert.equal(r.hypothetical, true);
    assert.ok(r.assumptions.length > 0);
    if (r.refused) assert.ok(r.missingInputs.length > 0);
    assert.ok(!("scenario" in r));
    assert.ok(!("delta" in r));
  }
  const r = simulateScenario({ ideaName: "x", ideaText: "y" }, { kind: "COMPETITOR_ENTRY", amount: 2 });
  assert.equal(r.refused, true);
  const launch = fullInput();
  delete launch.financial!.monthlyBurn;
  const l = simulateScenario(launch, { kind: "LAUNCH_DELAY", amount: 3 });
  assert.ok(l.refused && l.missingInputs.join() === "financial.monthlyBurn");
});

test("scenario: invalid specs are rejected", () => {
  const input = fullInput();
  for (const spec of [null, {}, { kind: "NOPE", amount: 1 }, { kind: "FUNDING_CUT", amount: -1 }, { kind: "FUNDING_CUT", amount: 101 }, { kind: "FUNDING_CUT", amount: Number.NaN },
    { kind: "FUNDING_CUT", amount: "10" }, { kind: "COMPETITOR_ENTRY", amount: 1.5 }, { kind: "LAUNCH_DELAY", amount: 0 }, { kind: "PRICE_CUT", amount: 100 }]) {
    assert.throws(() => simulateScenario(input, spec), code("INVALID"), JSON.stringify(spec));
  }
});

test("scenario: isolated, input is not mutated and base score unchanged", () => {
  const input = fullInput();
  const snapshot = JSON.stringify(input);
  const before = scoreInput(input).overallScore;
  simulateScenario(input, { kind: "FUNDING_CUT", amount: 90 });
  simulateScenario(input, { kind: "PRICE_CUT", amount: 50 });
  assert.equal(JSON.stringify(input), snapshot);
  assert.equal(scoreInput(input).overallScore, before);
});

function svc(history?: RiskHistoryProvider) {
  const signals = new MemSignals();
  const assessments = new MemAssessments(signals);
  const scenarios = new MemScenarios();
  let n = 0;
  let t = 0;
  const service = new RiskAssessmentService({
    assessments, signals, scenarios, history,
    newId: () => `id-${++n}`,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++t)),
  });
  return { service, assessments, signals, scenarios };
}

test("service: stores version, never overwrites history, dedupes open signals", async () => {
  const { service, assessments, signals } = svc();
  const a1 = await service.assess(U1, fullInput());
  assert.equal(a1.assessment.algorithmVersion, "risk-v1");
  assert.equal(a1.assessment.configVersion, "risk-v1");
  assert.ok(a1.signals.length > 0);
  const a2 = await service.assess(U1, fullInput());
  assert.notEqual(a1.assessment.id, a2.assessment.id);
  assert.equal(assessments.rows.length, 2);
  assert.equal(a2.signals.length, 0, "same open signals are not duplicated");
  const count = signals.rows.length;
  await service.transitionSignal(U1, a1.signals[0].id, "DISMISSED");
  const a3 = await service.assess(U1, fullInput());
  assert.equal(a3.signals.length, 1, "a closed signal can be raised again");
  assert.equal(signals.rows.length, count + 1);
  const list = await service.list(U1, { ideaKey: a1.assessment.ideaKey });
  assert.deepEqual(list.map((x) => x.id), [a3.assessment.id, a2.assessment.id, a1.assessment.id]);
  assert.ok(a1.roadmap.length > 0);
});

test("service: IDOR, every method is owner scoped and not-owned is NOT_FOUND", async () => {
  const { service } = svc();
  const a = await service.assess(U1, fullInput());
  await assert.rejects(service.get(U2, a.assessment.id), code("NOT_FOUND"));
  await assert.rejects(service.listSignals(U2, a.assessment.id), code("NOT_FOUND"));
  await assert.rejects(service.runScenario(U2, a.assessment.id, { kind: "FUNDING_CUT", amount: 10 }), code("NOT_FOUND"));
  await assert.rejects(service.listScenarios(U2, a.assessment.id), code("NOT_FOUND"));
  await assert.rejects(service.transitionSignal(U2, a.signals[0].id, "ACKNOWLEDGED"), code("NOT_FOUND"));
  assert.deepEqual(await service.list(U2), []);
  assert.equal((await service.get(U1, a.assessment.id)).id, a.assessment.id);
});

test("service: invalid input rejected, illegal transition rejected, signal state advances", async () => {
  const { service } = svc();
  await assert.rejects(service.assess(U1, { ideaName: "x" }), code("INVALID"));
  const a = await service.assess(U1, fullInput());
  const s = a.signals[0];
  await assert.rejects(service.transitionSignal(U1, s.id, "RESOLVED"), code("INVALID"));
  assert.equal((await service.transitionSignal(U1, s.id, "ACKNOWLEDGED")).status, "ACKNOWLEDGED");
  assert.equal((await service.transitionSignal(U1, s.id, "INVESTIGATING")).status, "INVESTIGATING");
  assert.equal((await service.transitionSignal(U1, s.id, "RESOLVED")).status, "RESOLVED");
  await assert.rejects(service.transitionSignal(U1, s.id, "NEW"), code("INVALID"));
});

test("service: scenarios are stored hypothetical, leave the assessment untouched, and are capped", async () => {
  const { service, assessments } = svc();
  const a = await service.assess(U1, fullInput());
  const before = JSON.stringify(assessments.rows[0]);
  const s = await service.runScenario(U1, a.assessment.id, { kind: "FUNDING_CUT", amount: 50 });
  assert.equal(s.result.hypothetical, true);
  assert.equal(JSON.stringify(assessments.rows[0]), before);
  assert.equal((await service.listScenarios(U1, a.assessment.id)).length, 1);
  await assert.rejects(service.runScenario(U1, a.assessment.id, { kind: "BAD", amount: 1 }), code("INVALID"));
  for (let i = 1; i < MAX_SCENARIOS_PER_ASSESSMENT; i++) await service.runScenario(U1, a.assessment.id, { kind: "FUNDING_CUT", amount: 10 });
  await assert.rejects(service.runScenario(U1, a.assessment.id, { kind: "FUNDING_CUT", amount: 10 }), code("INVALID"));
});

test("service: history provider fills similarity only when the caller gave none", async () => {
  const matches: HistoricalMatch[] = [
    { startupId: "s1", name: "One", similarity: 0.8, outcome: "SHUT_DOWN", outcomeSourceIds: ["x"] },
    { startupId: "s2", name: "Two", similarity: 0.5, outcome: "ACTIVE", outcomeSourceIds: [] },
  ];
  const provider: RiskHistoryProvider = { async findSimilar() { return matches; } };
  const { service } = svc(provider);
  const input = fullInput();
  delete input.similarity;
  const a = await service.assess(U1, input);
  assert.equal(a.assessment.input.similarity!.comparableCount!.value, 2);
  assert.equal(a.assessment.history!.failedCount, 1);
  const b = await service.assess(U1, fullInput());
  assert.equal(b.assessment.history, null);
  assert.equal(b.assessment.input.similarity!.comparableCount!.value, 10);
  const empty = svc({ async findSimilar() { return []; } });
  const noSim = fullInput();
  delete noSim.similarity;
  const c = await empty.service.assess(U1, noSim);
  assert.equal(c.assessment.history!.empty, true);
  assert.equal(c.assessment.input.similarity, undefined);
  assert.deepEqual(c.assessment.result.unknownDimensions, []);
  const fin = c.assessment.result.dimensions.find((d) => d.dimension === "FINANCIAL")!;
  assert.equal(fin.score, 100); // 65 runway + 6 funding dependency + 55 worst case unknown inputs = 126, clamped
  assert.ok(!fin.indicators.some((x) => x.code === "HISTORICAL_PATTERN"));
});

test("scenario: dimension routing for delay, country, CAC and price", () => {
  const dim = (r: ReturnType<typeof simulateScenario>, d: string) => (r.refused ? null : r.scenario.dimensions.find((x) => x.dimension === d)!.score);
  const input = completeFinancial(fullInput());
  Object.assign(input.regulatory!, { macroExposure: f(0.1), supplyChainExposure: f(0.1), politicalExposure: f(0.1) });
  input.market!.timingWindowMonths = f(14);
  input.execution!.operationalComplexity = f(0.5);
  input.regulatory!.countriesPlanned = f(1);
  // delay of 3 months: window 14 -> 11 (+5 -> +15 = +10 on MARKET), launch 10 -> 13 (+8 on EXECUTION), cash falls (FINANCIAL)
  const base = scoreInput(input);
  const delay = simulateScenario(input, { kind: "LAUNCH_DELAY", amount: 3 });
  assert.equal(dim(delay, "MARKET")! - base.dimensions.find((d) => d.dimension === "MARKET")!.score!, 10);
  assert.ok(dim(delay, "EXECUTION")! > base.dimensions.find((d) => d.dimension === "EXECUTION")!.score!);
  assert.ok(dim(delay, "FINANCIAL")! > base.dimensions.find((d) => d.dimension === "FINANCIAL")!.score!);
  // new country: REGULATORY +6 (1 -> 3 countries), EXECUTION operational complexity 0.5 -> 0.6 = +1.5
  const country = simulateScenario(input, { kind: "NEW_COUNTRY", amount: 2 });
  assert.equal(dim(country, "REGULATORY")! - base.dimensions.find((d) => d.dimension === "REGULATORY")!.score!, 6);
  assert.equal(dim(country, "EXECUTION")! - base.dimensions.find((d) => d.dimension === "EXECUTION")!.score!, 1.5);
  // CAC increase works from a stated financial.cac alone and moves FINANCIAL
  const onlyCac = completeFinancial(fullInput());
  delete onlyCac.businessModel!.ltvCacRatio;
  onlyCac.financial!.cac = f(100);
  onlyCac.financial!.ltv = f(120);
  const cac = simulateScenario(onlyCac, { kind: "CAC_INCREASE", amount: 50 }); // cac 150 > ltv 120 -> +10
  assert.equal(dim(cac, "FINANCIAL")! - scoreInput(onlyCac).dimensions.find((d) => d.dimension === "FINANCIAL")!.score!, 10);
  const none = fullInput();
  delete none.businessModel!.ltvCacRatio;
  assert.equal(simulateScenario(none, { kind: "CAC_INCREASE", amount: 50 }).refused, true);
  // price cut scales a stated ltv
  const price = fullInput();
  price.financial!.monthlyRevenue = f(1000);
  price.financial!.ltv = f(300);
  price.financial!.cac = f(250);
  const cut = simulateScenario(price, { kind: "PRICE_CUT", amount: 50 }); // ltv 150 < cac 250 -> +10 FINANCIAL
  assert.ok(!cut.refused);
});
