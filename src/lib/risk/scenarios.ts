/**
 * What-if scenario simulator. Every result is HYPOTHETICAL and lists its assumptions. Inputs are
 * deep-cloned, so the caller's data is never mutated. A scenario whose required inputs are
 * absent is refused: no numeric output is produced from invented values.
 *
 * Rules (each changes a copy of the input, then the normal scoring runs):
 *  FUNDING_CUT pct:      cashOnHand * (1 - pct/100)
 *  CAC_INCREASE pct:     ltvCacRatio / (1 + pct/100)
 *  RETENTION_DROP points: monthlyRetentionPct - points (floor 0)
 *  COMPETITOR_ENTRY n:   competitorCount + n
 *  LAUNCH_DELAY months:  cashOnHand - months * max(0, burn - revenue) (floor 0); plannedLaunchMonths + months if given
 *  NEW_COUNTRY n:        countriesPlanned + n
 *  PRICE_CUT pct:        monthlyRevenue * (1 - pct/100); ltvCacRatio scaled the same way if given;
 *                        grossMarginPct recomputed assuming unit cost is unchanged (needs grossMarginPct, else skipped)
 */
import { ServiceError } from "../intelligence/services/errors.ts";
import { resolveConfig } from "./config.ts";
import type { RiskConfig } from "./config.ts";
import { round } from "./input.ts";
import type { RiskInput } from "./input.ts";
import { scoreInput } from "./scoring.ts";
import type { RiskAssessmentResult, RiskBand } from "./types.ts";

export const SCENARIO_KINDS = ["FUNDING_CUT", "CAC_INCREASE", "RETENTION_DROP", "COMPETITOR_ENTRY", "LAUNCH_DELAY", "NEW_COUNTRY", "PRICE_CUT"] as const;
export type ScenarioKind = (typeof SCENARIO_KINDS)[number];

export interface ScenarioSpec {
  kind: ScenarioKind;
  /** Percent for FUNDING_CUT, CAC_INCREASE, PRICE_CUT. Points for RETENTION_DROP. Count for COMPETITOR_ENTRY, NEW_COUNTRY. Months for LAUNCH_DELAY. */
  amount: number;
}

interface Bound {
  min: number;
  max: number;
  integer: boolean;
  unit: string;
}
const BOUNDS: Record<ScenarioKind, Bound> = {
  FUNDING_CUT: { min: 0, max: 100, integer: false, unit: "percent" },
  CAC_INCREASE: { min: 0, max: 1000, integer: false, unit: "percent" },
  RETENTION_DROP: { min: 0, max: 100, integer: false, unit: "points" },
  COMPETITOR_ENTRY: { min: 1, max: 1000, integer: true, unit: "competitors" },
  LAUNCH_DELAY: { min: 1, max: 60, integer: true, unit: "months" },
  NEW_COUNTRY: { min: 1, max: 100, integer: true, unit: "countries" },
  PRICE_CUT: { min: 0, max: 99, integer: false, unit: "percent" },
};

export type ScenarioResult =
  | {
      hypothetical: true;
      refused: false;
      kind: ScenarioKind;
      amount: number;
      assumptions: string[];
      baseline: { overallScore: number; band: RiskBand };
      scenario: RiskAssessmentResult;
      delta: number;
    }
  | {
      hypothetical: true;
      refused: true;
      kind: ScenarioKind;
      amount: number;
      assumptions: string[];
      reason: string;
      missingInputs: string[];
    };

export function validateScenario(spec: unknown): ScenarioSpec {
  const s = spec as Partial<ScenarioSpec> | null;
  if (typeof s !== "object" || s === null) throw new ServiceError("INVALID", "scenario must be an object");
  if (typeof s.kind !== "string" || !(SCENARIO_KINDS as readonly string[]).includes(s.kind)) throw new ServiceError("INVALID", "unknown scenario kind");
  const b = BOUNDS[s.kind as ScenarioKind];
  const a = s.amount;
  if (typeof a !== "number" || !Number.isFinite(a) || a < b.min || a > b.max || (b.integer && !Number.isInteger(a))) {
    throw new ServiceError("INVALID", `amount must be ${b.integer ? "an integer" : "a number"} from ${b.min} to ${b.max} ${b.unit}`);
  }
  return { kind: s.kind as ScenarioKind, amount: a };
}

const HYPO = "HYPOTHETICAL: this is a what-if, not a forecast. Unchanged inputs stay as provided.";

export function simulateScenario(input: RiskInput, rawSpec: unknown, config: RiskConfig = resolveConfig()): ScenarioResult {
  const spec = validateScenario(rawSpec);
  const copy = structuredClone(input);
  const assumptions = [HYPO];
  const refuse = (missing: string[]): ScenarioResult => ({
    hypothetical: true,
    refused: true,
    kind: spec.kind,
    amount: spec.amount,
    assumptions,
    reason: `Refused: required inputs are absent (${missing.join(", ")}). No numbers are invented.`,
    missingInputs: missing,
  });
  const x = spec.amount;
  switch (spec.kind) {
    case "FUNDING_CUT": {
      const f = copy.financial?.cashOnHand;
      if (!f) return refuse(["financial.cashOnHand"]);
      f.value = round(f.value * (1 - x / 100), 2);
      assumptions.push(`Cash on hand falls by ${x}% with burn and revenue unchanged.`);
      break;
    }
    case "CAC_INCREASE": {
      const r = copy.businessModel?.ltvCacRatio;
      if (!r) return refuse(["businessModel.ltvCacRatio"]);
      r.value = round(r.value / (1 + x / 100), 3);
      assumptions.push(`CAC rises ${x}% with LTV unchanged, so LTV/CAC is divided by ${round(1 + x / 100, 3)}.`);
      break;
    }
    case "RETENTION_DROP": {
      const r = copy.businessModel?.monthlyRetentionPct;
      if (!r) return refuse(["businessModel.monthlyRetentionPct"]);
      r.value = Math.max(0, r.value - x);
      assumptions.push(`Monthly retention falls by ${x} percentage points. LTV/CAC is not recomputed.`);
      break;
    }
    case "COMPETITOR_ENTRY": {
      const c = copy.competition?.competitorCount;
      if (!c) return refuse(["competition.competitorCount"]);
      c.value += x;
      assumptions.push(`${x} new competitors enter. Incumbent dominance is unchanged.`);
      break;
    }
    case "LAUNCH_DELAY": {
      const f = copy.financial;
      if (!f?.cashOnHand || !f.monthlyBurn) {
        const missing: string[] = [];
        if (!f?.cashOnHand) missing.push("financial.cashOnHand");
        if (!f?.monthlyBurn) missing.push("financial.monthlyBurn");
        return refuse(missing);
      }
      const net = Math.max(0, f.monthlyBurn.value - (f.monthlyRevenue?.value ?? 0));
      f.cashOnHand.value = Math.max(0, round(f.cashOnHand.value - x * net, 2));
      if (copy.execution?.plannedLaunchMonths) copy.execution.plannedLaunchMonths.value += x;
      assumptions.push(`Launch slips ${x} months. Burn continues at net ${round(net, 2)} per month with no new revenue.`);
      break;
    }
    case "NEW_COUNTRY": {
      const c = copy.regulatory?.countriesPlanned;
      if (!c) return refuse(["regulatory.countriesPlanned"]);
      c.value += x;
      assumptions.push(`${x} more countries are entered. Licence counts are not changed, so regulatory impact may be understated.`);
      break;
    }
    case "PRICE_CUT": {
      const rev = copy.financial?.monthlyRevenue;
      if (!rev) return refuse(["financial.monthlyRevenue"]);
      const keep = 1 - x / 100;
      rev.value = round(rev.value * keep, 2);
      const l = copy.businessModel?.ltvCacRatio;
      if (l) l.value = round(l.value * keep, 3);
      const gm = copy.businessModel?.grossMarginPct;
      if (gm) gm.value = round((1 - (1 - gm.value / 100) / keep) * 100, 2);
      assumptions.push(`Price falls ${x}% with volume, unit cost and CAC unchanged. A price cut often changes volume, which is not modelled.`);
      break;
    }
  }
  const base = scoreInput(input, config);
  const scenario = scoreInput(copy, config);
  return {
    hypothetical: true,
    refused: false,
    kind: spec.kind,
    amount: x,
    assumptions,
    baseline: { overallScore: base.overallScore, band: base.band },
    scenario,
    delta: round(scenario.overallScore - base.overallScore, 1),
  };
}

