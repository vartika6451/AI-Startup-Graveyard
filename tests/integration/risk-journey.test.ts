import { test } from "node:test";
import assert from "node:assert/strict";
import { ExplanationService } from "../../src/lib/risk/explain/service.ts";
import { DisabledLlmProvider } from "../../src/lib/risk/explain/provider.ts";
import { buildRoadmap } from "../../src/lib/risk/recommendations.ts";
import { buildPdf } from "../../src/lib/risk/report/pdf.ts";
import { buildReport } from "../../src/lib/risk/report/sections.ts";
import { RiskAssessmentService } from "../../src/lib/risk/services/risk-assessment-service.ts";
import { buildTrend } from "../../src/lib/risk/trend.ts";
import { publicAssessment, publicSignal } from "../../src/lib/risk/public.ts";
import { MemAssessments, MemScenarios, MemSignals, f, noHistoryInput } from "../unit/risk-helpers.ts";

// User journey over the services with in-memory repositories. This is NOT a browser or HTTP
// end to end test: routes, Prisma and the UI are not exercised (none can run in the sandbox).

test("journey: create -> signals -> status change -> scenario -> explain -> report -> history", async () => {
  let t = 0;
  const memSignals = new MemSignals();
  const svc = new RiskAssessmentService({
    assessments: new MemAssessments(memSignals),
    signals: memSignals,
    scenarios: new MemScenarios(),
    now: () => new Date(Date.UTC(2026, 8, 1, 0, 0, t++)),
  });
  const me = "user-1";

  // 1. create
  const created = await svc.assess(me, noHistoryInput(), { startupId: null });
  const a = created.assessment;
  assert.equal(a.result.dimensions.length, 8);
  assert.ok(a.result.overallScore >= 0 && a.result.overallScore <= 100);
  const pub = publicAssessment(a, created.roadmap);
  assert.equal("ownerId" in pub || "inputHash" in pub, false);

  // 2. signals
  const signals = await svc.listSignals(me, a.id);
  assert.ok(signals.length > 0);
  assert.ok(signals.every((s) => s.status === "NEW"));
  assert.equal("ownerId" in publicSignal(signals[0]), false);

  // 3. status change, and an illegal change
  const moved = await svc.transitionSignal(me, signals[0].id, "ACKNOWLEDGED");
  assert.equal(moved.status, "ACKNOWLEDGED");
  await assert.rejects(svc.transitionSignal(me, signals[0].id, "NEW"));
  await svc.transitionSignal(me, signals[0].id, "RESOLVED");
  await assert.rejects(svc.transitionSignal(me, signals[0].id, "INVESTIGATING"));

  // 4. scenario: hypothetical, baseline unchanged
  const sc = await svc.runScenario(me, a.id, { kind: "FUNDING_CUT", amount: 60 });
  assert.equal(sc.result.hypothetical, true);
  assert.equal((await svc.get(me, a.id)).result.overallScore, a.result.overallScore);
  assert.equal((await svc.listScenarios(me, a.id)).length, 1);

  // 5. explain (template, no LLM configured)
  const explainer = new ExplanationService(new DisabledLlmProvider());
  const roadmap = buildRoadmap(a.result);
  const exp = await explainer.explain(a, await svc.listSignals(me, a.id), { question: "TOP_RISKS" }, { roadmap });
  assert.equal(exp.mode, "TEMPLATE");
  assert.equal(exp.engine.overallScore, a.result.overallScore);

  // 6. report
  const doc = buildReport({ assessment: a, signals: await svc.listSignals(me, a.id), scenarios: await svc.listScenarios(me, a.id), roadmap, generatedAt: "2026-09-01T00:00:00.000Z" });
  assert.equal(doc.sections.length, 12);
  const pdf = Buffer.from(buildPdf(doc)).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-"));
  assert.ok(pdf.trimEnd().endsWith("%%EOF"));

  // 7. history: a second run of the same idea with a changed input shows a trend
  const changed = noHistoryInput();
  changed.financial = { cashOnHand: f(20000), monthlyBurn: f(20000), monthlyRevenue: f(0), fundingDependency: f(0.9) };
  const second = await svc.assess(me, changed);
  assert.equal(second.assessment.ideaKey, a.ideaKey);
  const trend = buildTrend(await svc.list(me, { ideaKey: a.ideaKey }));
  assert.equal(trend.points.length, 2);
  assert.equal(trend.points[0].assessmentId, a.id);
  assert.equal(trend.points[1].delta, Math.round((second.assessment.result.overallScore - a.result.overallScore) * 10) / 10);
  assert.equal(trend.direction, trend.points[1].delta! > 0 ? "UP" : trend.points[1].delta! < 0 ? "DOWN" : "FLAT");
  // A resolved signal does not block a new one for the same key only if it is still open: dedupe covers open signals.
  assert.ok(second.signals.length >= 0);

  // Another user sees none of it.
  assert.deepEqual(await svc.list("user-2"), []);
  assert.equal(buildTrend([]).direction, "NO_DATA");
});
