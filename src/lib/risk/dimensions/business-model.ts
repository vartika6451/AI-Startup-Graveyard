import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * C. Business model. Required: at least one of ltvCacRatio, grossMarginPct, revenueModelClear,
 * monthlyRetentionPct. Base 30. LTV/CAC: <1 +30, <3 +15, else 0. Gross margin: <20 +20, <50 +10.
 * Revenue model unclear +15. Monthly retention: <80 +15, <90 +5.
 */
export function scoreBusinessModel(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("BUSINESS_MODEL");
  const b = input.businessModel;
  const ltv = val(b?.ltvCacRatio);
  const gm = val(b?.grossMarginPct);
  const clear = val(b?.revenueModelClear);
  const ret = val(b?.monthlyRetentionPct);
  if (ltv === undefined && gm === undefined && clear === undefined && ret === undefined) {
    return a.insufficient(prior, ["businessModel.ltvCacRatio", "businessModel.grossMarginPct", "businessModel.revenueModelClear", "businessModel.monthlyRetentionPct"], "No business model data.");
  }
  a.add("BASE", "Baseline", 30);
  if (ltv !== undefined) {
    a.add("LTV_CAC", `LTV/CAC ${ltv}`, ltv < 1 ? 30 : ltv < 3 ? 15 : 0);
    if (ltv < 3) a.mitigate("Raise LTV or cut acquisition cost until LTV/CAC reaches 3 or more.", 1);
  } else a.missing.push("businessModel.ltvCacRatio");
  if (gm !== undefined) {
    a.add("GROSS_MARGIN", `Gross margin ${gm}%`, gm < 20 ? 20 : gm < 50 ? 10 : 0);
    if (gm < 50) a.mitigate("Review unit costs and pricing to lift gross margin.", 2);
  } else a.missing.push("businessModel.grossMarginPct");
  if (clear !== undefined) {
    a.add("REVENUE_MODEL", clear ? "Revenue model is defined" : "Revenue model is unclear", clear ? 0 : 15);
    if (!clear) a.mitigate("Define who pays, for what, and how much, and test it.", 1);
  } else a.missing.push("businessModel.revenueModelClear");
  if (ret !== undefined) {
    a.add("RETENTION", `Monthly retention ${ret}%`, ret < 80 ? 15 : ret < 90 ? 5 : 0);
    if (ret < 90) a.mitigate("Investigate churn drivers with exit interviews and cohort analysis.", 2);
  } else a.missing.push("businessModel.monthlyRetentionPct");
  return a.scored(fieldConfidence([b?.ltvCacRatio, b?.grossMarginPct, b?.revenueModelClear, b?.monthlyRetentionPct], 4));
}
