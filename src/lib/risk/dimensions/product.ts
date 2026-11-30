import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/**
 * B. Product. Required: at least one product input. Base 20 plus indicators, clamped 0 to 100.
 * Problem not genuine +25. Value clarity +15 * (1 - value). PMF evidence NONE +25, WEAK +15,
 * MODERATE +5, STRONG -5. Differentiation +20 * (1 - value). Switching likelihood +15 * value.
 * Dependence on immature technology +10.
 */
export function scoreProduct(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("PRODUCT");
  const p = input.product;
  const keys = ["problemGenuine", "valueClarity", "pmfEvidence", "differentiation", "switchingLikelihood", "immatureTechDependence"] as const;
  if (!p || keys.every((k) => val(p[k]) === undefined)) {
    return a.insufficient(prior, keys.map((k) => `product.${k}`), "No product data. Product risk is unknown, not low.");
  }
  a.add("BASE", "Baseline", 20);
  const genuine = a.use("product.problemGenuine", p.problemGenuine, 25);
  if (genuine !== undefined) {
    a.add("PROBLEM", genuine ? "Problem is confirmed as genuine" : "Problem is not confirmed as genuine", genuine ? 0 : 25);
    if (!genuine) a.mitigate("Interview target customers to confirm the problem is real and painful.", 1);
  }
  const clarity = a.use("product.valueClarity", p.valueClarity, 15);
  if (clarity !== undefined) {
    a.add("VALUE_CLARITY", `Value proposition clarity ${Math.round(clarity * 100)}%`, 15 * (1 - clarity));
    if (clarity < 0.5) a.mitigate("State the value proposition in one sentence and test it with target customers.", 2);
  }
  const pmf = a.use("product.pmfEvidence", p.pmfEvidence, 25);
  if (pmf !== undefined) {
    a.add("PMF", `Product market fit evidence ${pmf}`, { NONE: 25, WEAK: 15, MODERATE: 5, STRONG: -5 }[pmf]);
    if (pmf === "NONE" || pmf === "WEAK") a.mitigate("Run a retention or paid pilot to produce product market fit evidence.", 1);
  }
  const diff = a.use("product.differentiation", p.differentiation, 20);
  if (diff !== undefined) a.add("DIFFERENTIATION", `Differentiation ${Math.round(diff * 100)}%`, 20 * (1 - diff));
  const sw = a.use("product.switchingLikelihood", p.switchingLikelihood, 15);
  if (sw !== undefined) a.add("SWITCHING", `Switching likelihood ${Math.round(sw * 100)}%`, 15 * sw);
  const imm = a.use("product.immatureTechDependence", p.immatureTechDependence, 10);
  if (imm) {
    a.add("IMMATURE_TECH", "Product depends on immature technology", 10);
    a.warnings.push("The product depends on technology that is not yet mature.");
  }
  addHistory(a, input);
  return a.scored();
}
