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

  constructor(dimension: RiskDimension) {
    this.dimension = dimension;
  }

  add(code: string, label: string, points: number, origin: Origin = "MEASURED"): void {
    this.indicators.push({ code, label, points, origin });
  }

  /** Reads an optional input, records it as expected, and records it as missing when absent. */
  use<T>(path: string, f: Field<T> | undefined): T | undefined {
    this.used.push(f);
    if (f === undefined) this.missing.push(path);
    return f?.value;
  }

  mitigate(text: string, priority: 1 | 2 | 3 = 2): void {
    this.mitigation.push({ dimension: this.dimension, text, priority, origin: "MEASURED" });
  }

  total(): number {
    return round(clamp(this.indicators.reduce((a, i) => a + i.points, 0)), 1);
  }

  /**
   * Missing optional inputs are unknown, not benign. Each absent expected input adds an UNKNOWN_INPUT
   * indicator worth an equal share of the gap between the unknown prior and the known baseline
   * (BASE or RUNWAY points), so a dimension with nothing but its baseline lands on the prior and
   * a partial dimension is never scored as if the missing inputs were favourable. A supplied input
   * can still lower the score when it is better than the neutral share, which is real information.
   * Limit: withholding an input that would have scored above its neutral share can still lower the
   * score, because the neutral share is an average and not each input's worst case.
   */
  scored(prior: number): DimensionResult {
    const expected = this.used.length;
    const present = this.used.filter((f) => f !== undefined).length;
    const absent = expected - present;
    const known = this.indicators.filter((i) => i.code === "BASE" || i.code === "RUNWAY").reduce((x, i) => x + i.points, 0);
    if (absent > 0 && expected > 0) {
      const share = Math.max(0, prior - known) / expected;
      const uplift = share * absent;
      if (uplift > 0) {
        this.indicators.push({ code: "UNKNOWN_INPUT", label: `${absent} of ${expected} inputs not provided, counted as unknown (neutral prior share), not as safe`, points: uplift, origin: "INFERRED" });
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
