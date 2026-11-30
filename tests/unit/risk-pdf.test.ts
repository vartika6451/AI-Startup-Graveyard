import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdf, escapePdfText, wrapLine, PDF_LIMITS } from "../../src/lib/risk/report/pdf.ts";
import { buildReport, REPORT_SECTION_TITLES } from "../../src/lib/risk/report/sections.ts";
import { RiskAssessmentService } from "../../src/lib/risk/services/risk-assessment-service.ts";
import { MemAssessments, MemScenarios, MemSignals, noHistoryInput } from "./risk-helpers.ts";

const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");

test("pdf has header, xref with correct offsets, trailer and %%EOF", () => {
  const s = text(buildPdf({ title: "T", sections: [{ heading: "H", lines: ["hello"] }] }));
  assert.ok(s.startsWith("%PDF-1.4\n"));
  assert.ok(s.endsWith("%%EOF\n"));
  const sx = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
  assert.equal(s.slice(sx, sx + 4), "xref");
  const count = Number(/xref\n0 (\d+)\n/.exec(s)![1]);
  const entries = [...s.slice(sx).matchAll(/(\d{10}) (\d{5}) n \n/g)];
  assert.equal(entries.length, count - 1);
  entries.forEach((m, i) => assert.equal(s.slice(Number(m[1]), Number(m[1]) + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  assert.match(s, /\/Type \/Catalog/);
  assert.match(s, /\/Count 1/);
});

test("text escaping: parentheses, backslash, controls and non-latin1", () => {
  assert.equal(escapePdfText("a(b)c\\d"), "a\\(b\\)c\\\\d");
  assert.equal(escapePdfText("x\u0000y\u0007z"), "x y z");
  assert.equal(escapePdfText("日本 €"), "?? ?");
  const s = text(buildPdf({ title: "evil ) >> endobj (", sections: [{ heading: "h", lines: ["a ) Tj ET /JS (app.alert(1)) ("] }] }));
  assert.match(s, /\(a \\\) Tj ET \/JS \\\(app\.alert\\\(1\\\)\\\) \\\(\) Tj/);
  assert.equal(/\/JS\b(?!.*\\\()/.test(s.split("stream")[1] ?? ""), false);
  assert.equal(s.includes("/OpenAction"), false);
});

test("wrapping splits long lines and long words", () => {
  const lines = wrapLine("word ".repeat(100), 40);
  assert.ok(lines.every((l) => l.length <= 40));
  assert.ok(wrapLine("x".repeat(300), 90).every((l) => l.length <= 90));
});

test("page count is capped and the output says it was truncated", () => {
  const lines = Array.from({ length: 400 }, (_, i) => `line ${i}`);
  const sections = Array.from({ length: 60 }, (_, i) => ({ heading: `S${i}`, lines }));
  const s = text(buildPdf({ title: "big", sections }));
  assert.ok(Number(/\/Count (\d+)/.exec(s)![1]) <= PDF_LIMITS.maxPages);
  assert.match(s, /report truncated at page limit/);
});

test("report has the 12 required sections with date, method version, confidence, limitations, hypothetical labels", async () => {
  const svc = (() => { const signals = new MemSignals(); return new RiskAssessmentService({ assessments: new MemAssessments(signals), signals, scenarios: new MemScenarios() }); })();
  const { assessment, signals, roadmap } = await svc.assess("u1", noHistoryInput());
  const sc = await svc.runScenario("u1", assessment.id, { kind: "FUNDING_CUT", amount: 50 });
  const doc = buildReport({ assessment, signals, scenarios: [sc], roadmap, generatedAt: "2026-09-01T00:00:00.000Z" });
  assert.deepEqual(doc.sections.map((s) => s.heading), [...REPORT_SECTION_TITLES]);
  assert.equal(doc.sections.length, 12);
  const all = doc.sections.flatMap((s) => s.lines).join("\n");
  assert.match(all, /Method version: risk-v1/);
  assert.match(all, /Assessment date: /);
  assert.match(all, /Confidence: \d+%/);
  assert.match(all, /HYPOTHETICAL FUNDING_CUT/);
  assert.match(all, /not a probability of failure/);
  const pdf = text(buildPdf(doc));
  assert.ok(pdf.startsWith("%PDF-") && pdf.endsWith("%%EOF\n"));
});
