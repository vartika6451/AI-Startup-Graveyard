import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * F. Market timing. Required: stage or marketGrowthPct. Stage: EMERGING 55, GROWING 25,
 * MATURE 40, DECLINING 80, unknown stage 50. Growth: < 0 -> +15, > 20 -> -10 (floor 0).
 */
export function scoreTiming(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("TIMING");
  const t = input.timing;
  const stage = val(t?.stage);
  const growth = val(t?.marketGrowthPct);
  if (stage === undefined && growth === undefined) return a.insufficient(prior, ["timing.stage", "timing.marketGrowthPct"], "Market timing unknown.");
  if (stage !== undefined) {
    a.add("STAGE", `Market stage ${stage}`, { EMERGING: 55, GROWING: 25, MATURE: 40, DECLINING: 80 }[stage]);
    if (stage === "EMERGING") a.warnings.push("Emerging markets carry demand timing risk.");
    if (stage === "DECLINING") a.mitigate("Validate that a declining market still has a profitable niche, or reposition.", 1);
  } else {
    a.add("STAGE_UNKNOWN", "Market stage unknown", 50);
    a.missing.push("timing.stage");
  }
  if (growth !== undefined) {
    if (growth < 0) a.add("SHRINKING", `Market growth ${growth}%`, 15);
    else if (growth > 20) a.add("FAST_GROWTH", `Market growth ${growth}%`, -10);
    else a.add("MODERATE_GROWTH", `Market growth ${growth}%`, 0);
  } else a.missing.push("timing.marketGrowthPct");
  return a.scored(fieldConfidence([t?.stage, t?.marketGrowthPct], 2));
}
