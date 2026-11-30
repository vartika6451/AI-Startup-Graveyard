/**
 * Builds the 12 report sections from stored data only. Nothing here calls a model or reads
 * another user's data. Scenario results are labelled hypothetical.
 */
import type { StoredAssessment, StoredScenario, StoredSignal } from "../services/risk-assessment-service.ts";
import type { RoadmapItem } from "../recommendations.ts";
import { BAND_LABELS, DIMENSION_LABELS } from "../types.ts";
import type { PdfDocument, PdfSection } from "./pdf.ts";

export const REPORT_SECTION_TITLES = [
  "1. Summary",
  "2. Overall risk score",
  "3. How to read this report",
  "4. Dimension scores",
  "5. Main risk drivers",
  "6. Risk signals",
  "7. Historical comparison",
  "8. Evidence and sources",
  "9. Unknown and missing data",
  "10. Mitigation roadmap",
  "11. Scenarios (hypothetical)",
  "12. Limitations and methodology",
] as const;

const pct = (n: number) => `${Math.round(n * 100)}%`;

export interface ReportData {
  assessment: StoredAssessment;
  signals: readonly StoredSignal[];
  scenarios: readonly StoredScenario[];
  roadmap: readonly RoadmapItem[];
  generatedAt: string;
}

export function buildReport(d: ReportData): PdfDocument {
  const a = d.assessment;
  const r = a.result;
  const S: PdfSection[] = [];
  const sec = (i: number, lines: string[]) => S.push({ heading: REPORT_SECTION_TITLES[i], lines });

  sec(0, [
    `Idea: ${a.ideaName}`,
    `Assessment date: ${a.createdAt}`,
    `Report generated: ${d.generatedAt}`,
    `Method version: ${a.algorithmVersion}. Configuration version: ${a.configVersion}.`,
    `Linked startup record: ${a.startupId ? a.startupId : "none (ad-hoc idea)"}`,
  ]);
  sec(1, [
    `Overall risk index: ${r.overallScore} out of 100 (${BAND_LABELS[r.band]}). Higher means more risk.`,
    `Confidence: ${pct(r.confidence)}. Data completeness: ${pct(r.completeness)}.`,
    `Evidence quality: ${r.evidenceQuality === null ? "not provided" : pct(r.evidenceQuality)}.`,
    r.disclaimer,
  ]);
  sec(2, [
    "The score is a heuristic index computed by fixed rules from the inputs listed in this report. It is not a probability of failure and has not been validated against held out outcomes.",
    "Labels: MEASURED comes from inputs or stored data. INFERRED comes from a heuristic. AI_GENERATED text never changes a score.",
    "Unknown data never lowers risk: an unscored dimension counts at a neutral-high prior and lowers confidence. Inside a scored dimension, inputs that were not provided are scored at their worst case (unknown inputs assumed worst case), so withholding data never lowers a score.",
  ]);
  sec(3, r.dimensions.map((x) => `${DIMENSION_LABELS[x.dimension]}: ${x.known ? `${x.effectiveScore} (${x.category ? BAND_LABELS[x.category] : "n/a"}), confidence ${pct(x.confidence)}` : `unknown, counted at prior ${x.effectiveScore}`}`));
  const drivers: string[] = [];
  for (const x of r.dimensions) for (const i of x.indicators) if (i.code !== "BASE" && i.points >= 5) drivers.push(`${DIMENSION_LABELS[x.dimension]}: ${i.label} (+${Math.round(i.points * 10) / 10} points, ${i.origin})`);
  sec(4, drivers.length ? drivers.slice(0, 40) : ["No single indicator added 5 or more points."]);
  sec(5, d.signals.length ? d.signals.map((s) => `[${s.severity}] [${s.status}] ${DIMENSION_LABELS[s.dimension]}: ${s.title} (${s.origin})`) : ["No signals were raised for this assessment."]);
  const h = a.history;
  sec(6, h
    ? [
        `Comparable startups with known outcomes: ${h.comparableCount}. Shut down: ${h.failedCount}. Similarity is not causation.`,
        ...h.patterns.map((p) => `HISTORICAL: ${p.summary}`),
        ...h.limitations,
        ...h.conflicts,
      ]
    : ["No historical comparison was run for this assessment. This is unknown, not safe."]);
  const ev: string[] = [];
  for (const x of r.dimensions) for (const e of x.evidence) ev.push(`${DIMENSION_LABELS[x.dimension]}: ${e.note}${e.sourceUrl ? ` (source: ${e.sourceUrl})` : ""}`);
  for (const p of h?.patterns ?? []) for (const e of p.evidence) ev.push(`Source ${e.sourceId ?? "n/a"} for startup ${e.startupId ?? "n/a"}: ${e.note}`);
  sec(7, ev.length ? ev.slice(0, 80) : ["No evidence records are attached to this assessment."]);
  const miss = r.dimensions.filter((x) => x.missingInputs.length > 0).map((x) => `${DIMENSION_LABELS[x.dimension]}: ${x.missingInputs.join(", ")}`);
  sec(8, miss.length ? miss : ["Every dimension had the inputs it looks at."]);
  sec(9, d.roadmap.length ? d.roadmap.map((m) => `${m.phase} (${DIMENSION_LABELS[m.dimension]}): ${m.text}`) : ["No mitigation items."]);
  sec(10, d.scenarios.length
    ? d.scenarios.flatMap((s) => {
        const x = s.result;
        const head = `HYPOTHETICAL ${x.kind} ${x.amount}: `;
        if (x.refused) return [`${head}refused. ${x.reason}`, ...x.assumptions];
        return [`${head}overall ${x.scenario.overallScore} (${BAND_LABELS[x.scenario.band]}), change ${x.delta >= 0 ? "+" : ""}${x.delta} from ${x.baseline.overallScore}.`, ...x.assumptions];
      })
    : ["No scenarios were run. Scenarios are what-if exercises, not forecasts."]);
  sec(11, [
    "Weights and thresholds are server configuration and are heuristic. No calibration against labelled outcomes has been run.",
    "Inputs marked USER_PROVIDED were not independently verified. Competitor and historical matches are inferred from similarity.",
    "This report is not financial, legal or investment advice.",
  ]);
  return { title: `Startup risk report: ${a.ideaName}`, sections: S };
}
