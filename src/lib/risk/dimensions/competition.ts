import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * A. Market competition and saturation. Required: competitorCount or incumbentDominance.
 * Base 20. Competitor count: 0 -> 0, 1-3 -> +10, 4-10 -> +25, >10 -> +40.
 * Incumbent dominance (0..1): +40 * dominance. Clamped to 0..100.
 */
export function scoreCompetition(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("COMPETITION");
  const c = input.competition;
  const count = val(c?.competitorCount);
  const dom = val(c?.incumbentDominance);
  if (count === undefined && dom === undefined) {
    return a.insufficient(prior, ["competition.competitorCount", "competition.incumbentDominance"], "No competition data. Zero competitors is not assumed.");
  }
  a.add("BASE", "Baseline competition risk", 20);
  if (count !== undefined) {
    const pts = count === 0 ? 0 : count <= 3 ? 10 : count <= 10 ? 25 : 40;
    a.add("COMPETITOR_COUNT", `${count} known competitors`, pts);
    if (count === 0) a.warnings.push("Zero competitors can mean no market. Verify demand.");
    if (pts >= 25) a.mitigate("Define a narrow wedge that incumbents under-serve and test it with paying customers.", 1);
  } else a.missing.push("competition.competitorCount");
  if (dom !== undefined) {
    a.add("INCUMBENT_DOMINANCE", `Incumbents hold ${Math.round(dom * 100)}% of the market`, 40 * dom);
    if (dom >= 0.6) a.mitigate("Plan distribution that avoids head-on competition with dominant incumbents.", 1);
  } else a.missing.push("competition.incumbentDominance");
  return a.scored(fieldConfidence([c?.competitorCount, c?.incumbentDominance], 2));
}
