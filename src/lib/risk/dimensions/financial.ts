import { round } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/** Runway in months, or null when it cannot be computed. Infinity when revenue covers burn. */
export function computeRunway(input: RiskInput): number | null {
  const f = input.financial;
  const cash = val(f?.cashOnHand);
  const burn = val(f?.monthlyBurn);
  if (cash === undefined || burn === undefined) return null;
  const net = burn - (val(f?.monthlyRevenue) ?? 0);
  if (net <= 0) return Infinity;
  return cash / net;
}

/**
 * E. Financial. Required: cashOnHand AND monthlyBurn. Without both the dimension returns a null
 * score and INSUFFICIENT_DATA, and no financial figure is invented. Net burn = burn - revenue.
 * Runway months: infinite (revenue covers burn) 10, <3 95, <6 80, <9 65, <12 50, <18 35, <24 20, else 10.
 * Optional indicators, each only when provided: revenue growth <0 +15, <5 +5, >=15 -5; profitable -10;
 * funding dependency +15 * value; debt above cash +15, any debt +5; top customer share >50 +15, >30 +8;
 * LTV below CAC +10.
 */
export function scoreFinancial(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("FINANCIAL");
  const f = input.financial;
  const runway = computeRunway(input);
  if (runway === null) {
    const missing: string[] = [];
    if (val(f?.cashOnHand) === undefined) missing.push("financial.cashOnHand");
    if (val(f?.monthlyBurn) === undefined) missing.push("financial.monthlyBurn");
    return a.insufficient(prior, missing, "Insufficient data: runway needs cash on hand and monthly burn. No financial score is invented.");
  }
  const cash = a.use("financial.cashOnHand", f?.cashOnHand, 0);
  a.use("financial.monthlyBurn", f?.monthlyBurn, 0);
  const rev = a.use("financial.monthlyRevenue", f?.monthlyRevenue, 0);
  const pts = runway === Infinity ? 10 : runway < 3 ? 95 : runway < 6 ? 80 : runway < 9 ? 65 : runway < 12 ? 50 : runway < 18 ? 35 : runway < 24 ? 20 : 10;
  a.add("RUNWAY", runway === Infinity ? "Revenue covers burn" : `Runway ${round(runway, 1)} months`, pts);
  if (rev === undefined) a.warnings.push("Monthly revenue not provided. Runway assumes no revenue.");
  if (pts >= 65) a.mitigate("Extend runway: cut burn or start a raise now. Fundraising typically takes months.", 1);
  const growth = a.use("financial.monthlyRevenueGrowthPct", f?.monthlyRevenueGrowthPct, 15);
  if (growth !== undefined) a.add("REVENUE_GROWTH", `Monthly revenue growth ${growth}%`, growth < 0 ? 15 : growth < 5 ? 5 : growth >= 15 ? -5 : 0);
  const prof = a.use("financial.profitable", f?.profitable, 0);
  if (prof) a.add("PROFITABLE", "Profitable", -10);
  const dep = a.use("financial.fundingDependency", f?.fundingDependency, 15);
  if (dep !== undefined) {
    a.add("FUNDING_DEPENDENCY", `Funding dependency ${Math.round(dep * 100)}%`, 15 * dep);
    if (dep >= 0.7) a.mitigate("Reduce reliance on one funding source with revenue or a second source.", 2);
  }
  const debt = a.use("financial.debt", f?.debt, 15);
  if (debt !== undefined && debt > 0) {
    a.add("DEBT", debt > (cash ?? 0) ? "Debt exceeds cash on hand" : "Carries debt", debt > (cash ?? 0) ? 15 : 5);
    if (debt > (cash ?? 0)) a.mitigate("Plan debt service and renegotiate terms before cash runs low.", 1);
  }
  const conc = a.use("financial.topCustomerSharePct", f?.topCustomerSharePct, 15);
  if (conc !== undefined && conc > 30) {
    a.add("REVENUE_CONCENTRATION", `Largest customer is ${conc}% of revenue`, conc > 50 ? 15 : 8);
    a.mitigate("Diversify revenue so no single customer exceeds 30%.", 2);
  }
  const cac = a.use("financial.cac", f?.cac, 10, "financial.ltvBelowCac");
  const ltv = a.use("financial.ltv", f?.ltv, 10, "financial.ltvBelowCac");
  if (cac !== undefined && ltv !== undefined && ltv < cac) a.add("LTV_BELOW_CAC", `LTV ${ltv} is below CAC ${cac}`, 10);
  addHistory(a, input);
  return a.scored();
}
