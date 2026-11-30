/**
 * Deterministic explanation built only from engine output and stored evidence. No model.
 * Labels: GENERATED is text written by this template or a model. HISTORICAL_FACT is a
 * statement taken from a stored historical pattern that cites stored sources.
 */
import type { ExplainContext } from "./context.ts";
import type { QuestionId } from "./questions.ts";

export type StatementLabel = "GENERATED" | "HISTORICAL_FACT";

export interface Statement {
  text: string;
  label: StatementLabel;
  evidenceIds: string[];
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function templateStatements(ctx: ExplainContext, q: QuestionId): Statement[] {
  const g = (text: string, evidenceIds: string[] = []): Statement => ({ text, label: "GENERATED", evidenceIds });
  const known = ctx.dimensions.filter((d) => d.known);
  const ranked = [...known].sort((a, b) => b.effectiveScore - a.effectiveScore);
  const unknown = ctx.dimensions.filter((d) => !d.known);
  const out: Statement[] = [];
  const overall = g(`The overall risk index is ${ctx.overallScore} out of 100 (${ctx.band}). It is a heuristic index, not a probability of failure.`);

  switch (q) {
    case "WHY_SCORE":
    case "FREE_TEXT":
      out.push(overall);
      for (const d of ranked.slice(0, 3)) {
        const top = [...d.indicators].sort((a, b) => b.points - a.points)[0];
        out.push(g(`${d.label} scored ${d.effectiveScore}${top ? `, mainly from: ${top.label} (+${top.points} points)` : ""}.`));
      }
      if (unknown.length > 0) out.push(g(`${unknown.map((d) => d.label).join(", ")} could not be scored. Unknown dimensions count at a neutral-high prior, so missing data never lowers the score.`));
      if (q === "FREE_TEXT") out.push(g("Free text questions are answered with this general summary. Only the listed questions get a focused answer."));
      break;
    case "TOP_RISKS":
      for (const d of ranked.slice(0, 3)) out.push(g(`${d.label}: ${d.effectiveScore} out of 100.`));
      for (const s of ctx.signals.filter((x) => x.severity === "HIGH" || x.severity === "CRITICAL").slice(0, 4)) out.push(g(`Signal (${s.severity}): ${s.title}`));
      if (out.length === 0) out.push(g("No dimension or signal is at a high level in the stored assessment."));
      break;
    case "EVIDENCE": {
      for (const e of ctx.evidence.slice(0, 6)) out.push({ text: e.text, label: e.kind === "HISTORICAL" ? "HISTORICAL_FACT" : "GENERATED", evidenceIds: [e.id] });
      if (out.length === 0) out.push(g("No evidence is stored for this assessment. The score rests on the inputs you provided."));
      break;
    }
    case "REDUCE_RISK":
    case "FIRST_STEPS": {
      const items = ctx.roadmap.filter((r) => (q === "FIRST_STEPS" ? r.priority === 1 : true)).slice(0, 5);
      for (const r of items) out.push(g(`${r.dimension}: ${r.text}`));
      if (items.length === 0) out.push(g("No mitigation is stored for this assessment."));
      break;
    }
    case "MISSING_DATA":
      for (const d of ctx.dimensions.filter((x) => x.missingInputs.length > 0).slice(0, 8)) out.push(g(`${d.label}: ${d.missingInputs.join(", ")}.`));
      if (out.length === 0) out.push(g("Every dimension had the inputs it looks at."));
      out.push(g(`Completeness is ${pct(ctx.completeness)}.`));
      break;
    case "SIMILAR_FAILURES": {
      const h = ctx.history;
      if (!h || h.comparableCount === 0) {
        out.push(g("No comparable startups with known outcomes were found. That is unknown, not safe."));
      } else {
        out.push(g(`${h.failedCount} of ${h.comparableCount} comparable startups with known outcomes shut down. Similarity is not causation.`));
        for (const p of h.patterns.slice(0, 5)) out.push({ text: p.summary, label: "HISTORICAL_FACT", evidenceIds: p.evidenceIds });
      }
      for (const l of (h?.limitations ?? []).slice(0, 3)) out.push(g(l));
      break;
    }
    case "CONFIDENCE":
      out.push(g(`Confidence is ${pct(ctx.confidence)} and completeness is ${pct(ctx.completeness)}.`));
      if (ctx.evidenceQuality !== null) out.push(g(`Evidence quality is ${pct(ctx.evidenceQuality)} and scales confidence.`));
      if (unknown.length > 0) out.push(g(`${unknown.length} dimension(s) are unknown, which lowers confidence.`));
      out.push(g("Scores are heuristic and have not been validated against held out outcomes."));
      break;
  }
  return out;
}
