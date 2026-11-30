import { fieldConfidence, round } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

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
 * D. Funding and runway. Required: cashOnHand AND monthlyBurn. Without both the dimension
 * returns a null score and INSUFFICIENT_DATA. Net burn = burn - revenue. Runway months:
 * infinite (revenue covers burn) 10, <3 95, <6 80, <9 65, <12 50, <18 35, <24 20, else 10.
 */
export function scoreFunding(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("FUNDING");
  const f = input.financial;
  const runway = computeRunway(input);
  if (runway === null) {
    const missing: string[] = [];
    if (val(f?.cashOnHand) === undefined) missing.push("financial.cashOnHand");
    if (val(f?.monthlyBurn) === undefined) missing.push("financial.monthlyBurn");
    return a.insufficient(prior, missing, "Insufficient data: runway needs cash on hand and monthly burn. No financial score is invented.");
  }
  const pts = runway === Infinity ? 10 : runway < 3 ? 95 : runway < 6 ? 80 : runway < 9 ? 65 : runway < 12 ? 50 : runway < 18 ? 35 : runway < 24 ? 20 : 10;
  a.add("RUNWAY", runway === Infinity ? "Revenue covers burn" : `Runway ${round(runway, 1)} months`, pts);
  if (val(f?.monthlyRevenue) === undefined) {
    a.warnings.push("Monthly revenue not provided. Runway assumes no revenue.");
    a.missing.push("financial.monthlyRevenue");
  }
  if (pts >= 65) a.mitigate("Extend runway: cut burn or start a raise now. Fundraising typically takes months.", 1);
  return a.scored(fieldConfidence([f?.cashOnHand, f?.monthlyBurn, f?.monthlyRevenue], 3));
}
