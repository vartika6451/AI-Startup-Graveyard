import { clamp, fieldConfidence, round } from "../input.ts";
import type { Field } from "../input.ts";
import type { DimensionResult, EvidenceRef, Indicator, Mitigation, Origin, RiskDimension } from "../types.ts";

/** Builder that accumulates indicator points. Score is the clamped sum of points. */
export class Acc {
  dimension: RiskDimension;
  indicators: Indicator[] = [];
  evidence: EvidenceRef[] = [];
  warnings: string[] = [];
  mitigation: Mitigation[] = [];
  missing: string[] = [];
  /** Inputs this dimension looked at, and how many it expected. Drives confidence and data completeness. */
  private used: Array<Field<unknown> | undefined> = [];
  private worstByGroup = new Map<string, number>();
  private absentGroups = new Set<string>();

  constructor(dimension: RiskDimension) {
    this.dimension = dimension;
  }

  add(code: string, label: string, points: number, origin: Origin = "MEASURED"): void {
    this.indicators.push({ code, label, points, origin });
  }

  /**
   * Reads an optional input, records it as expected, and records it as missing when absent.
   * `worst` is the most points this input can add to the dimension. An absent input is scored at
   * that worst case (see scored()). Inputs that only matter together (for example cac and ltv)
   * share a `group`, and the group's worst case is counted once when any member is absent.
   */
  use<T>(path: string, f: Field<T> | undefined, worst: number, group: string = path): T | undefined {
    this.used.push(f);
    this.worstByGroup.set(group, Math.max(this.worstByGroup.get(group) ?? 0, worst));
    if (f === undefined) {
      this.missing.push(path);
      this.absentGroups.add(group);
    }
    return f?.value;
  }

  mitigate(text: string, priority: 1 | 2 | 3 = 2): void {
    this.mitigation.push({ dimension: this.dimension, text, priority, origin: "MEASURED" });
  }

  total(): number {
    return round(clamp(this.indicators.reduce((a, i) => a + i.points, 0)), 1);
  }

  /**
   * Missing optional inputs are unknown, and unknown is assumed worst case. Each absent input (or
   * input group) adds its maximum possible points through one UNKNOWN_INPUT indicator. Omitting an
   * input therefore never scores lower than providing it with any value, for every input of every
   * dimension. Cost: a dimension with a few inputs and many absent ones can score high, and a
   * dimension with no usable inputs at all is not scored (null, prior applied at the overall level),
   * so the score steps up when a first input is supplied to an otherwise empty dimension.
   * HISTORICAL_PATTERN is not a user input and is exempt: no comparables adds no points.
   */
  scored(): DimensionResult {
    const expected = this.used.length;
    const present = this.used.filter((f) => f !== undefined).length;
    const absent = expected - present;
    if (absent > 0) {
      let uplift = 0;
      for (const g of this.absentGroups) uplift += this.worstByGroup.get(g) ?? 0;
      if (uplift > 0) {
        this.indicators.push({ code: "UNKNOWN_INPUT", label: `${absent} of ${expected} inputs not provided: unknown inputs assumed worst case, not safe`, points: uplift, origin: "INFERRED" });
      }
    }
    const score = this.total();
    return {
      dimension: this.dimension,
      score,
      status: "SCORED",
      effectiveScore: score,
      known: true,
      category: null,
      confidence: fieldConfidence(this.used, expected),
      dataCompleteness: expected > 0 ? round(present / expected, 3) : 0,
      indicators: this.indicators,
      evidence: this.evidence,
      warnings: this.warnings,
      mitigation: this.mitigation,
      missingInputs: this.missing,
    };
  }

  insufficient(prior: number, missingInputs: string[], warning: string): DimensionResult {
    return {
      dimension: this.dimension,
      score: null,
      status: "INSUFFICIENT_DATA",
      effectiveScore: prior,
      known: false,
      category: null,
      confidence: 0,
      dataCompleteness: 0,
      indicators: [],
      evidence: [],
      warnings: [warning, ...this.warnings],
      mitigation: [
        { dimension: this.dimension, text: `Provide: ${missingInputs.join(", ")}. Unknown is treated as elevated risk, not as safe.`, priority: 2, origin: "MEASURED" },
      ],
      missingInputs,
    };
  }
}

export function val<T>(f: Field<T> | undefined): T | undefined {
  return f?.value;
}

export type Scorer = (input: import("../input.ts").RiskInput, prior: number) => DimensionResult;

/**
 * Historical pattern indicator shared by the dimensions that history can inform (market, product,
 * business model, competition, financial, execution). It is added only to a dimension that is
 * already scored from its own inputs, so history never turns an unknown dimension into a known
 * one. Points: 10 * failed share of comparables (5 * share with fewer than 3 comparables). This is
 * similarity, not causation, and is labelled INFERRED.
 */
export function addHistory(a: Acc, input: import("../input.ts").RiskInput): void {
  const s = input.similarity;
  const n = val(s?.comparableCount);
  if (n === undefined || n === 0) return;
  const failed = Math.min(val(s?.failedCount) ?? 0, n);
  const share = failed / n;
  const top = val(s?.topFailedSimilarity);
  const pts = (n < 3 ? 5 : 10) * share;
  a.add("HISTORICAL_PATTERN", `${failed} of ${n} comparable startups shut down${top !== undefined ? `, closest failed similarity ${round(top, 2)}` : ""} (similarity, not causation)`, pts, "INFERRED");
  if (n < 3) a.warnings.push("Fewer than 3 comparables. Share of failures is weak evidence.");
}
