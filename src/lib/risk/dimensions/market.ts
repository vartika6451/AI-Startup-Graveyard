import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/**
 * A. Market. Required: at least one market input. Base 20 plus indicators, clamped 0 to 100.
 * Timing: stage EMERGING +30, MATURE +15, DECLINING +45, GROWING 0. Growth: <0 +15, <=2 +8, >20 -10.
 * Size: <1e6 +20, <1e8 +8. Validated demand: false +25, true -10. Saturation +20 * value.
 * Barriers +15 * value. Changing needs +10. Timing window: <12 months +15, <24 months +5.
 * Historical pattern indicator added only when the dimension is already scored.
 */
export function scoreMarket(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("MARKET");
  const m = input.market;
  const keys = ["stage", "marketGrowthPct", "marketSizeUsd", "validatedDemand", "saturation", "barriersLevel", "changingNeeds", "timingWindowMonths"] as const;
  if (!m || keys.every((k) => val(m[k]) === undefined)) {
    return a.insufficient(prior, keys.map((k) => `market.${k}`), "No market data. Market risk is unknown, not low.");
  }
  a.add("BASE", "Baseline", 20);
  const stage = a.use("market.stage", m.stage, 45);
  if (stage !== undefined) {
    a.add("MARKET_TIMING", `Market stage ${stage}`, { EMERGING: 30, GROWING: 0, MATURE: 15, DECLINING: 45 }[stage]);
    if (stage === "EMERGING") a.warnings.push("Emerging markets carry demand timing risk.");
    if (stage === "DECLINING") a.mitigate("Validate that a declining market still has a profitable niche, or reposition.", 1);
  }
  const g = a.use("market.marketGrowthPct", m.marketGrowthPct, 15);
  if (g !== undefined) {
    if (g < 0) {
      a.add("MARKET_DECLINING", `Market shrinking ${g}% a year`, 15);
      a.warnings.push("The market is shrinking.");
    } else if (g <= 2) {
      a.add("MARKET_STAGNANT", `Market growth ${g}% a year is stagnant`, 8);
    } else if (g > 20) a.add("MARKET_FAST_GROWTH", `Market growth ${g}% a year`, -10);
  }
  const size = a.use("market.marketSizeUsd", m.marketSizeUsd, 20);
  if (size !== undefined) a.add("MARKET_SIZE", `Market size ${size}`, size < 1e6 ? 20 : size < 1e8 ? 8 : 0);
  const demand = a.use("market.validatedDemand", m.validatedDemand, 25);
  if (demand !== undefined) {
    a.add("DEMAND", demand ? "Demand has been validated" : "Demand is not validated", demand ? -10 : 25);
    if (!demand) a.mitigate("Validate demand with paying or committed customers before scaling spend.", 1);
  }
  const sat = a.use("market.saturation", m.saturation, 20);
  if (sat !== undefined) {
    a.add("SATURATION", `Market saturation ${Math.round(sat * 100)}%`, 20 * sat);
    if (sat >= 0.7) a.mitigate("Target an under-served segment instead of the saturated core market.", 2);
  }
  const bar = a.use("market.barriersLevel", m.barriersLevel, 15);
  if (bar !== undefined) a.add("BARRIERS", `Regulatory or economic barriers ${Math.round(bar * 100)}%`, 15 * bar);
  const ch = a.use("market.changingNeeds", m.changingNeeds, 10);
  if (ch) {
    a.add("CHANGING_NEEDS", "Customer needs are changing", 10);
    a.mitigate("Re-check customer needs on a fixed cadence and keep the first version small.", 3);
  }
  const win = a.use("market.timingWindowMonths", m.timingWindowMonths, 15);
  if (win !== undefined) a.add("TIMING_WINDOW", `Market window closes in ${win} months`, win < 12 ? 15 : win < 24 ? 5 : 0);
  addHistory(a, input);
  return a.scored();
}
