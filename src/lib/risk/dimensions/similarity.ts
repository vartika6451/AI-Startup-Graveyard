import { fieldConfidence, round } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * B. Similarity to failed startups. Required: comparableCount > 0. Zero comparables is
 * unknown, not safe. Base 20, + 50 * failedShare (failed / comparable), + 30 * topFailedSimilarity.
 * Fewer than 3 comparables adds a warning and lowers confidence.
 */
export function scoreSimilarity(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("SIMILARITY");
  const s = input.similarity;
  const n = val(s?.comparableCount);
  if (n === undefined || n === 0) {
    return a.insufficient(prior, ["similarity.comparableCount (stored comparable startups)"], "No comparable startups found. This is unknown, not safe.");
  }
  const failed = Math.min(val(s?.failedCount) ?? 0, n);
  const top = val(s?.topFailedSimilarity);
  const share = failed / n;
  a.add("BASE", "Baseline", 20);
  a.add("FAILED_SHARE", `${failed} of ${n} comparable startups shut down (similarity, not causation)`, 50 * share, "MEASURED");
  if (top !== undefined) a.add("TOP_FAILED_SIMILARITY", `Closest failed comparable similarity ${round(top, 2)}`, 30 * top, "INFERRED");
  else a.missing.push("similarity.topFailedSimilarity");
  if (n < 3) a.warnings.push("Fewer than 3 comparables. Share of failures is weak evidence.");
  if (share >= 0.5) a.mitigate("Study the closest failed comparables in the graveyard and document how this idea differs.", 1);
  const base = fieldConfidence([s?.comparableCount, s?.failedCount, s?.topFailedSimilarity], 3);
  return a.scored(round(n < 3 ? base * 0.6 : base, 3));
}
