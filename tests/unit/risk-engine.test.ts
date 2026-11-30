import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RISK_CONFIG, resolveConfig, validateConfig } from "../../src/lib/risk/config.ts";
import { assessRisk, bandFor, scoreInput } from "../../src/lib/risk/scoring.ts";
import { validateRiskInput } from "../../src/lib/risk/input.ts";
import { buildRoadmap } from "../../src/lib/risk/recommendations.ts";
import { calibrationStatus } from "../../src/lib/risk/calibration.ts";
import { DIMENSIONS } from "../../src/lib/risk/types.ts";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import { f, fullInput } from "./risk-helpers.ts";

const byDim = (r: ReturnType<typeof scoreInput>, d: string) => r.dimensions.find((x) => x.dimension === d)!;

test("per-dimension scores match hand computed values", () => {
  const r = scoreInput(fullInput());
  const expected = { COMPETITION: 65, SIMILARITY: 64, BUSINESS_MODEL: 60, FUNDING: 65, EVIDENCE: 45, TIMING: 15, REGULATORY: 66, EXECUTION: 40 };
  for (const [d, s] of Object.entries(expected)) assert.equal(byDim(r, d).score, s, d);
});

test("overall equals sum(score*weight)/sum(weight), hand computed 54.4", () => {
  const r = scoreInput(fullInput());
  assert.equal(r.overallScore, 54.4);
  assert.equal(r.band, "MODERATE");
  assert.equal(r.completeness, 1);
  assert.equal(r.algorithmVersion, "risk-v1");
  assert.equal(r.configVersion, "risk-v1");
  assert.deepEqual(r.unknownDimensions, []);
});

test("custom weights change the result", () => {
  const w = Object.fromEntries(DIMENSIONS.map((d) => [d, 0])) as Record<(typeof DIMENSIONS)[number], number>;
  w.FUNDING = 50;
  w.TIMING = 50;
  const cfg = resolveConfig({ weights: w, version: "custom-1" });
  const r = scoreInput(fullInput(), cfg);
  assert.equal(r.overallScore, 40); // (50*65 + 50*15) / 100
  assert.equal(r.configVersion, "custom-1");
});

test("weights validation: negative, NaN, wrong sum, unknown key, bad prior", () => {
  const base = DEFAULT_RISK_CONFIG;
  assert.deepEqual(validateConfig(base), []);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, TIMING: -1 } }).length > 0);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, TIMING: Number.NaN } }).length > 0);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, TIMING: 11 } }).some((e) => e.includes("sum to 100")));
  assert.ok(validateConfig({ ...base, unknownPrior: 40 }).length > 0);
  assert.ok(validateConfig({ ...base, thresholds: { veryLowMax: 50, lowMax: 40, moderateMax: 60, highMax: 80 } }).length > 0);
  assert.throws(() => resolveConfig({ weights: { ...base.weights, TIMING: 99 } }), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
});

test("band boundaries 0,20,21,40,41,60,61,80,81,100", () => {
  const t = DEFAULT_RISK_CONFIG.thresholds;
  const expect: Array<[number, string]> = [[0, "VERY_LOW"], [20, "VERY_LOW"], [21, "LOW"], [40, "LOW"], [41, "MODERATE"], [60, "MODERATE"], [61, "HIGH"], [80, "HIGH"], [81, "VERY_HIGH"], [100, "VERY_HIGH"]];
  for (const [s, b] of expect) assert.equal(bandFor(s, t), b, String(s));
});

test("no data: every dimension unknown, overall is the prior, confidence zero, never low", () => {
  const r = scoreInput({ ideaName: "x", ideaText: "y" });
  assert.equal(r.unknownDimensions.length, 8);
  assert.equal(r.overallScore, 60);
  assert.equal(r.band, "MODERATE");
  assert.equal(r.completeness, 0);
  assert.equal(r.confidence, 0);
  for (const d of r.dimensions) {
    assert.equal(d.score, null);
    assert.equal(d.status, "INSUFFICIENT_DATA");
    assert.ok(d.missingInputs.length > 0);
  }
});

test("missing financial inputs: null score, insufficient data, lower confidence", () => {
  const full = scoreInput(fullInput());
  const inp = fullInput();
  delete inp.financial;
  const r = scoreInput(inp);
  const d = byDim(r, "FUNDING");
  assert.equal(d.score, null);
  assert.equal(d.status, "INSUFFICIENT_DATA");
  assert.match(d.warnings[0], /Insufficient data/);
  assert.ok(r.confidence < full.confidence);
  assert.ok(r.completeness < full.completeness);
  // only one of the two required fields is also insufficient
  const half = fullInput();
  delete half.financial!.monthlyBurn;
  assert.equal(byDim(scoreInput(half), "FUNDING").score, null);
});

test("missing data raises risk when the known value was low risk", () => {
  const safe = fullInput();
  safe.financial = { cashOnHand: f(600000), monthlyBurn: f(20000) }; // 30 months runway
  const withData = scoreInput(safe);
  assert.equal(byDim(withData, "FUNDING").score, 10);
  delete safe.financial;
  const without = scoreInput(safe);
  assert.ok(without.overallScore > withData.overallScore);
  assert.equal(byDim(without, "FUNDING").effectiveScore, 60);
});

test("runway rules", () => {
  const run = (cash: number, burn: number, rev = 0) => {
    const i = fullInput();
    i.financial = { cashOnHand: f(cash), monthlyBurn: f(burn), monthlyRevenue: f(rev) };
    return byDim(scoreInput(i), "FUNDING").score;
  };
  assert.equal(run(20000, 10000), 95); // 2 months
  assert.equal(run(50000, 10000), 80); // 5 months
  assert.equal(run(120000, 10000), 35); // 12 months
  assert.equal(run(10000, 5000, 5000), 10); // revenue covers burn
});

test("unknown similarity (zero comparables) is not safe", () => {
  const i = fullInput();
  i.similarity = { comparableCount: f(0, "HISTORICAL") };
  const d = byDim(scoreInput(i), "SIMILARITY");
  assert.equal(d.score, null);
  assert.equal(d.effectiveScore, 60);
});

test("source reliability lowers confidence", () => {
  const measured = fullInput();
  measured.competition = { competitorCount: f(5, "MEASURED"), incumbentDominance: f(0.5, "MEASURED") };
  const ai = fullInput();
  ai.competition = { competitorCount: f(5, "AI_GENERATED"), incumbentDominance: f(0.5, "AI_GENERATED") };
  assert.ok(byDim(scoreInput(ai), "COMPETITION").confidence < byDim(scoreInput(measured), "COMPETITION").confidence);
  assert.equal(byDim(scoreInput(ai), "COMPETITION").score, byDim(scoreInput(measured), "COMPETITION").score);
});

test("invalid input is rejected", () => {
  const bad = (mutate: (i: Record<string, unknown>) => void) => {
    const i = JSON.parse(JSON.stringify(fullInput())) as Record<string, unknown>;
    mutate(i);
    return validateRiskInput(i);
  };
  assert.equal(validateRiskInput(null).ok, false);
  assert.equal(validateRiskInput([]).ok, false);
  assert.equal(validateRiskInput({ ideaName: "", ideaText: "x" }).ok, false);
  assert.equal(validateRiskInput({ ideaName: "a", ideaText: "x".repeat(5001) }).ok, false);
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).cashOnHand = { value: -1, source: "USER_PROVIDED" }; }).ok, false);
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).cashOnHand = { value: Number.POSITIVE_INFINITY, source: "USER_PROVIDED" }; }).ok, false);
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).cashOnHand = { value: "5", source: "USER_PROVIDED" }; }).ok, false);
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).cashOnHand = { value: 5, source: "GUESS" }; }).ok, false);
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).cashOnHand = 5; }).ok, false);
  assert.equal(bad((i) => { (i.competition as Record<string, unknown>).incumbentDominance = { value: 1.5, source: "MEASURED" }; }).ok, false);
  assert.equal(bad((i) => { (i.timing as Record<string, unknown>).stage = { value: "SOON", source: "MEASURED" }; }).ok, false);
  assert.equal(bad((i) => { i.weights = { TIMING: 100 }; }).ok, false, "request cannot set weights");
  assert.equal(bad((i) => { (i.financial as Record<string, unknown>).extra = 1; }).ok, false);
  assert.equal(validateRiskInput(fullInput()).ok, true);
  assert.throws(() => assessRisk({ ideaName: "a" }), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
});

test("validated input is a deep copy", () => {
  const src = fullInput();
  const v = validateRiskInput(src);
  assert.ok(v.ok);
  if (v.ok) {
    v.input.financial!.cashOnHand!.value = 1;
    assert.equal(src.financial!.cashOnHand!.value, 120000);
  }
});

test("roadmap is ordered NOW first, deduped, and has no AI origin", () => {
  const r = scoreInput(fullInput());
  const road = buildRoadmap(r);
  assert.ok(road.length > 0);
  const phases = road.map((x) => x.phase);
  assert.deepEqual([...phases].sort((a, b) => ["NOW", "NEXT", "LATER"].indexOf(a) - ["NOW", "NEXT", "LATER"].indexOf(b)), phases);
  assert.equal(new Set(road.map((x) => `${x.dimension}|${x.text}`)).size, road.length);
  assert.ok(road.every((x) => x.origin !== "AI_GENERATED"));
  // unknown dimensions get a data-gathering item
  const empty = buildRoadmap(scoreInput({ ideaName: "x", ideaText: "y" }));
  assert.equal(empty.length, 8);
});

test("calibration status never claims calibration", () => {
  const s = calibrationStatus([{ assessmentId: "a", label: "FAILED", observedAt: "2026-01-01", sourceId: "s" }]);
  assert.equal(s.calibrated, false);
});
