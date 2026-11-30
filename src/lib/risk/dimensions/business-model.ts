import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/**
 * C. Business model. Required: at least one of ltvCacRatio, grossMarginPct, revenueModelClear,
 * monthlyRetentionPct. Base 30. LTV/CAC: <1 +30, <3 +15, else 0. Gross margin: <20 +20, <50 +10.
 * Revenue model unclear +15. Monthly retention: <80 +15, <90 +5.
 */
export function scoreBusinessModel(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("BUSINESS_MODEL");
  const b = input.businessModel;
  if (val(b?.ltvCacRatio) === undefined && val(b?.grossMarginPct) === undefined && val(b?.revenueModelClear) === undefined && val(b?.monthlyRetentionPct) === undefined) {
    return a.insufficient(prior, ["businessModel.ltvCacRatio", "businessModel.grossMarginPct", "businessModel.revenueModelClear", "businessModel.monthlyRetentionPct"], "No business model data.");
  }
  a.add("BASE", "Baseline", 30);
  const ltv = a.use("businessModel.ltvCacRatio", b?.ltvCacRatio, 30);
  if (ltv !== undefined) {
    a.add("LTV_CAC", `LTV/CAC ${ltv}`, ltv < 1 ? 30 : ltv < 3 ? 15 : 0);
    if (ltv < 3) a.mitigate("Raise LTV or cut acquisition cost until LTV/CAC reaches 3 or more.", 1);
  }
  const gm = a.use("businessModel.grossMarginPct", b?.grossMarginPct, 20);
  if (gm !== undefined) {
    a.add("GROSS_MARGIN", `Gross margin ${gm}%`, gm < 20 ? 20 : gm < 50 ? 10 : 0);
    if (gm < 50) a.mitigate("Review unit costs and pricing to lift gross margin.", 2);
  }
  const clear = a.use("businessModel.revenueModelClear", b?.revenueModelClear, 15);
  if (clear !== undefined) {
    a.add("REVENUE_MODEL", clear ? "Revenue model is defined" : "Revenue model is unclear", clear ? 0 : 15);
    if (!clear) a.mitigate("Define who pays, for what, and how much, and test it.", 1);
  }
  const ret = a.use("businessModel.monthlyRetentionPct", b?.monthlyRetentionPct, 15);
  if (ret !== undefined) {
    a.add("RETENTION", `Monthly retention ${ret}%`, ret < 80 ? 15 : ret < 90 ? 5 : 0);
    if (ret < 90) a.mitigate("Investigate churn drivers with exit interviews and cohort analysis.", 2);
  }
  addHistory(a, input);
  return a.scored();
}
