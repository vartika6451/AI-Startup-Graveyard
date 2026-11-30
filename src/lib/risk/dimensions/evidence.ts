import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * E. Evidence and data quality. Required: sourceCount. Source count points: 0 -> 90, 1 -> 70,
 * 2 -> 55, 3-4 -> 40, 5+ -> 25. If completeness (0..1) is given the score is averaged with
 * 100 * (1 - completeness). Low evidence raises risk because the score rests on less.
 */
export function scoreEvidence(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("EVIDENCE");
  const e = input.evidence;
  const n = val(e?.sourceCount);
  if (n === undefined) return a.insufficient(prior, ["evidence.sourceCount"], "Evidence quality unknown.");
  const base = n === 0 ? 90 : n === 1 ? 70 : n === 2 ? 55 : n < 5 ? 40 : 25;
  const comp = val(e?.completeness);
  if (comp !== undefined) {
    a.add("SOURCE_COUNT_AND_COMPLETENESS", `${n} sources, completeness ${Math.round(comp * 100)}%`, (base + 100 * (1 - comp)) / 2);
  } else {
    a.add("SOURCE_COUNT", `${n} sources`, base);
    a.missing.push("evidence.completeness");
  }
  if (n < 3) a.mitigate("Add independent sources for the key claims behind this assessment.", 1);
  return a.scored(fieldConfidence([e?.sourceCount, e?.completeness], 2));
}
