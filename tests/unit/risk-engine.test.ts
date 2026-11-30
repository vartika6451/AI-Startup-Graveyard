import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RISK_CONFIG, resolveConfig, validateConfig } from "../../src/lib/risk/config.ts";
import { assessRisk, bandFor, scoreInput } from "../../src/lib/risk/scoring.ts";
import { validateRiskInput } from "../../src/lib/risk/input.ts";
import { buildRoadmap } from "../../src/lib/risk/recommendations.ts";
import { calibrationStatus } from "../../src/lib/risk/calibration.ts";
import { DIMENSIONS } from "../../src/lib/risk/types.ts";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import { f, fullInput, noHistoryInput } from "./risk-helpers.ts";

const byDim = (r: ReturnType<typeof scoreInput>, d: string) => r.dimensions.find((x) => x.dimension === d)!;

test("DIMENSIONS are exactly the required eight, in order", () => {
  assert.deepEqual([...DIMENSIONS], ["MARKET", "PRODUCT", "BUSINESS_MODEL", "COMPETITION", "FINANCIAL", "EXECUTION", "TECHNOLOGY", "REGULATORY"]);
  for (const gone of ["SIMILARITY", "EVIDENCE", "TIMING", "FUNDING"]) assert.ok(!(DIMENSIONS as readonly string[]).includes(gone), gone);
});

test("default weights are 15/15/15/15/15/10/8/7 and sum to 100", () => {
  assert.deepEqual(DEFAULT_RISK_CONFIG.weights, { MARKET: 15, PRODUCT: 15, BUSINESS_MODEL: 15, COMPETITION: 15, FINANCIAL: 15, EXECUTION: 10, TECHNOLOGY: 8, REGULATORY: 7 });
  assert.equal(Object.values(DEFAULT_RISK_CONFIG.weights).reduce((a, b) => a + b, 0), 100);
});

test("every dimension result carries score, category, evidence, warnings, confidence, completeness, mitigation", () => {
  const r = scoreInput(fullInput());
  for (const d of r.dimensions) {
    assert.equal(typeof d.score, "number", d.dimension);
    assert.equal(d.category, bandFor(d.score!, DEFAULT_RISK_CONFIG.thresholds));
    assert.ok(Array.isArray(d.evidence) && Array.isArray(d.warnings) && Array.isArray(d.mitigation));
    assert.ok(d.confidence > 0 && d.confidence <= 1, d.dimension);
    assert.ok(d.dataCompleteness > 0 && d.dataCompleteness <= 1, d.dimension);
  }
  const none = scoreInput({ ideaName: "x", ideaText: "y" });
  for (const d of none.dimensions) {
    assert.equal(d.category, null);
    assert.equal(d.dataCompleteness, 0);
    assert.ok(d.mitigation.length > 0);
  }
});

test("per-dimension scores match hand computed values", () => {
  const r = scoreInput(fullInput());
  const expected = { MARKET: 74, PRODUCT: 61, BUSINESS_MODEL: 64, COMPETITION: 100, FINANCIAL: 100, EXECUTION: 95, TECHNOLOGY: 96, REGULATORY: 100 };
  for (const [d, s] of Object.entries(expected)) assert.equal(byDim(r, d).score, s, d);
});

test("overall equals sum(score*weight)/sum(weight), hand computed 84", () => {
  const r = scoreInput(fullInput());
  assert.equal(r.overallScore, 84); // (74+61+64+100+100)*15 + 95*10 + 96*8 + 100*7 = 8403 / 100
  assert.equal(r.band, "CRITICAL");
  assert.equal(r.completeness, 1);
  assert.equal(r.algorithmVersion, "risk-v1");
  assert.equal(r.configVersion, "risk-v1");
  assert.deepEqual(r.unknownDimensions, []);
});

test("custom weights change the result", () => {
  const w = Object.fromEntries(DIMENSIONS.map((d) => [d, 0])) as Record<(typeof DIMENSIONS)[number], number>;
  w.FINANCIAL = 50;
  w.MARKET = 50;
  const cfg = resolveConfig({ weights: w, version: "custom-1" });
  const r = scoreInput(fullInput(), cfg);
  assert.equal(r.overallScore, 87); // (50*100 + 50*74) / 100
  assert.equal(r.configVersion, "custom-1");
});

test("weights validation: negative, NaN, wrong sum, unknown key, bad prior", () => {
  const base = DEFAULT_RISK_CONFIG;
  assert.deepEqual(validateConfig(base), []);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, MARKET: -1 } }).length > 0);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, MARKET: Number.NaN } }).length > 0);
  assert.ok(validateConfig({ ...base, weights: { ...base.weights, MARKET: 16 } }).some((e) => e.includes("sum to 100")));
  assert.ok(validateConfig({ ...base, unknownPrior: 40 }).length > 0);
  assert.ok(validateConfig({ ...base, thresholds: { veryLowMax: 50, lowMax: 40, moderateMax: 60, highMax: 80 } }).length > 0);
  assert.throws(() => resolveConfig({ weights: { ...base.weights, MARKET: 99 } }), (e: unknown) => e instanceof ServiceError && e.code === "INVALID");
});

test("band boundaries 0,20,21,40,41,60,61,80,81,100", () => {
  const t = DEFAULT_RISK_CONFIG.thresholds;
  const expect: Array<[number, string]> = [[0, "VERY_LOW"], [20, "VERY_LOW"], [21, "LOW"], [40, "LOW"], [41, "MODERATE"], [60, "MODERATE"], [61, "HIGH"], [80, "HIGH"], [81, "CRITICAL"], [100, "CRITICAL"]];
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
  const d = byDim(r, "FINANCIAL");
  assert.equal(d.score, null);
  assert.equal(d.status, "INSUFFICIENT_DATA");
  assert.match(d.warnings[0], /Insufficient data/);
  assert.ok(r.confidence < full.confidence);
  assert.ok(r.completeness < full.completeness);
  // only one of the two required fields is also insufficient
  const half = fullInput();
  delete half.financial!.monthlyBurn;
  assert.equal(byDim(scoreInput(half), "FINANCIAL").score, null);
});

test("unknown optional financial inputs are assumed worst case, and dropping all financial inputs falls back to the prior", () => {
  const safe = noHistoryInput();
  safe.financial = { cashOnHand: f(600000), monthlyBurn: f(20000) }; // 30 months runway
  const withData = scoreInput(safe);
  // 10 runway + worst case of the 7 absent optional inputs: revenue 0, growth 15, profitable 0, funding 15, debt 15, customer share 15, cac and ltv together 10 = 70
  assert.equal(byDim(withData, "FINANCIAL").score, 80);
  const u = byDim(withData, "FINANCIAL").indicators.find((i) => i.code === "UNKNOWN_INPUT")!;
  assert.equal(u.points, 70);
  assert.match(u.label, /assumed worst case/);
  // Documented discontinuity: with no usable runway inputs the dimension is unknown and takes the prior (60), which is lower than 80.
  delete safe.financial;
  const without = scoreInput(safe);
  assert.equal(byDim(without, "FINANCIAL").score, null);
  assert.equal(byDim(without, "FINANCIAL").effectiveScore, 60);
});

test("runway rules", () => {
  const run = (cash: number, burn: number, rev = 0) => {
    const i = noHistoryInput();
    i.financial = { cashOnHand: f(cash), monthlyBurn: f(burn), monthlyRevenue: f(rev) };
    const d = byDim(scoreInput(i), "FINANCIAL");
    return { runway: d.indicators.find((x) => x.code === "RUNWAY")!.points, score: d.score };
  };
  assert.equal(run(20000, 10000).runway, 95); // 2 months
  assert.equal(run(50000, 10000).runway, 80); // 5 months
  assert.equal(run(120000, 10000).runway, 35); // 12 months
  assert.equal(run(600000, 10000).runway, 10); // 60 months
  // revenue covers burn: 10 runway + worst case of the 6 absent optional inputs (growth 15, funding 15, debt 15, customer share 15, cac and ltv 10, profitable 0) = 80
  assert.deepEqual(run(10000, 5000, 5000), { runway: 10, score: 80 });
});

test("history is not a dimension: no comparables adds nothing, and history never makes an unknown dimension known", () => {
  const base = scoreInput(noHistoryInput());
  const i = fullInput();
  i.similarity = { comparableCount: f(0, "HISTORICAL") };
  const zero = scoreInput(i);
  for (const d of DIMENSIONS) assert.equal(byDim(zero, d).score, byDim(base, d).score, d);
  const j = fullInput();
  delete j.market;
  const m = byDim(scoreInput(j), "MARKET");
  assert.equal(m.score, null);
  assert.equal(m.effectiveScore, 60);
  // history raises six dimensions by 10 * failed share (0.4), or less where the 100 clamp applies,
  // and leaves technology and regulatory alone
  const withHist = scoreInput(fullInput());
  for (const d of ["MARKET", "PRODUCT", "BUSINESS_MODEL", "COMPETITION", "FINANCIAL", "EXECUTION"]) {
    const diff = Math.round((byDim(withHist, d).score! - byDim(base, d).score!) * 10) / 10;
    if (byDim(withHist, d).score === 100) assert.ok(diff >= 0 && diff <= 4, d);
    else assert.equal(diff, 4, d);
  }
  for (const d of ["TECHNOLOGY", "REGULATORY"]) assert.equal(byDim(withHist, d).score, byDim(base, d).score, d);
  assert.ok(byDim(withHist, "MARKET").indicators.some((x) => x.code === "HISTORICAL_PATTERN" && x.origin === "INFERRED"));
});

test("evidence quality is not a dimension: it changes confidence only", () => {
  const strong = scoreInput(fullInput());
  const i = fullInput();
  i.evidence = { sourceCount: f(0, "MEASURED"), completeness: f(0, "MEASURED") };
  const weak = scoreInput(i);
  assert.equal(weak.overallScore, strong.overallScore);
  assert.ok(weak.confidence < strong.confidence);
  assert.equal(weak.evidenceQuality, 0);
  assert.equal(strong.evidenceQuality, 0.65); // (4/5 + 0.5) / 2 = 0.65
  const none = fullInput();
  delete none.evidence;
  assert.equal(scoreInput(none).evidenceQuality, null);
  assert.equal(scoreInput(none).overallScore, strong.overallScore);
});

test("new dimensions: market, product and technology hand values", () => {
  const r = scoreInput({
    ideaName: "x",
    ideaText: "y",
    market: { stage: f("DECLINING"), marketGrowthPct: f(-5), validatedDemand: f(false) }, // 20 + 45 + 15 + 25 = 105 -> 100
    // 20 - 0 - 0 - 5 - 0 = 15, plus the worst case of 2 absent inputs: switching 15 and immature technology 10, so 40
    product: { problemGenuine: f(true), valueClarity: f(1), pmfEvidence: f("STRONG"), differentiation: f(1) },
    // 20 + 30 + 12 + 10 = 72, plus the worst case of 5 absent inputs (15 + 15 + 15 + 15 + 15 = 75) = 147, clamped to 100
    technology: { maturity: f("EXPERIMENTAL"), aiModelDependency: f(1), ipConcern: f(true) },
  });
  assert.equal(byDim(r, "MARKET").score, 100);
  assert.equal(byDim(r, "PRODUCT").score, 40);
  assert.equal(byDim(r, "TECHNOLOGY").score, 100);
  assert.equal(byDim(r, "MARKET").category, "CRITICAL");
  assert.equal(byDim(r, "TECHNOLOGY").category, "CRITICAL");
  assert.ok(byDim(r, "MARKET").warnings.some((w) => /shrinking/.test(w)));
  // partial input lowers data completeness, and the absent inputs are scored at their worst case
  assert.ok(byDim(r, "PRODUCT").dataCompleteness < 1);
  assert.ok(byDim(r, "PRODUCT").missingInputs.includes("product.switchingLikelihood"));
});

test("financial extras: only provided data counts, nothing is invented", () => {
  const i = noHistoryInput();
  i.financial = {
    cashOnHand: f(120000), monthlyBurn: f(20000), // runway 6 months -> 65
    monthlyRevenueGrowthPct: f(-2), // +15
    debt: f(200000), // exceeds cash +15
    topCustomerSharePct: f(60), // +15
    cac: f(500), ltv: f(300), // +10
  };
  assert.equal(byDim(scoreInput(i), "FINANCIAL").score, 100); // 65+15+15+15+10 = 120 -> 100
  const only = noHistoryInput();
  only.financial = { debt: f(1), topCustomerSharePct: f(90), cac: f(5), ltv: f(1) };
  const d = byDim(scoreInput(only), "FINANCIAL");
  assert.equal(d.score, null, "no runway inputs means no financial score");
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
  assert.equal(bad((i) => { (i.market as Record<string, unknown>).stage = { value: "SOON", source: "MEASURED" }; }).ok, false);
  assert.equal(bad((i) => { i.weights = { MARKET: 100 }; }).ok, false, "request cannot set weights");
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
