import { clamp, round } from "../input.ts";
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

  constructor(dimension: RiskDimension) {
    this.dimension = dimension;
  }

  add(code: string, label: string, points: number, origin: Origin = "MEASURED"): void {
    this.indicators.push({ code, label, points, origin });
  }

  mitigate(text: string, priority: 1 | 2 | 3 = 2): void {
    this.mitigation.push({ dimension: this.dimension, text, priority, origin: "MEASURED" });
  }

  total(): number {
    return round(clamp(this.indicators.reduce((a, i) => a + i.points, 0)), 1);
  }

  scored(confidence: number): DimensionResult {
    const score = this.total();
    return {
      dimension: this.dimension,
      score,
      status: "SCORED",
      effectiveScore: score,
      known: true,
      confidence,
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
      confidence: 0,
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
