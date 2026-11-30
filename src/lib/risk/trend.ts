/**
 * Trend over stored assessments of one idea. Pure. A change in score reflects a change in the
 * inputs or the configuration between runs, not a forecast. Runs scored with a different
 * algorithm or configuration version are flagged because their scores are not comparable.
 */
import type { RiskBand, RiskDimension } from "./types.ts";

export interface TrendSource {
  id: string;
  createdAt: string;
  algorithmVersion: string;
  configVersion: string;
  result: { overallScore: number; band: RiskBand; confidence: number; dimensions: Array<{ dimension: RiskDimension; effectiveScore: number; known: boolean }> };
}

export interface TrendPoint {
  assessmentId: string;
  createdAt: string;
  overallScore: number;
  band: RiskBand;
  confidence: number;
  /** Change from the previous point, null for the first or when versions differ. */
  delta: number | null;
  comparable: boolean;
  dimensions: Array<{ dimension: RiskDimension; effectiveScore: number; known: boolean }>;
}

export interface Trend {
  points: TrendPoint[];
  direction: "NO_DATA" | "SINGLE" | "UP" | "DOWN" | "FLAT";
  note: string;
}

/** Input order does not matter. Output is oldest first. */
export function buildTrend(rows: readonly TrendSource[]): Trend {
  const sorted = [...rows].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)));
  const points: TrendPoint[] = [];
  let prev: TrendSource | null = null;
  for (const r of sorted) {
    const comparable = prev !== null && prev.algorithmVersion === r.algorithmVersion && prev.configVersion === r.configVersion;
    points.push({
      assessmentId: r.id,
      createdAt: r.createdAt,
      overallScore: r.result.overallScore,
      band: r.result.band,
      confidence: r.result.confidence,
      delta: prev && comparable ? Math.round((r.result.overallScore - prev.result.overallScore) * 10) / 10 : null,
      comparable: prev === null ? true : comparable,
      dimensions: r.result.dimensions.map((d) => ({ dimension: d.dimension, effectiveScore: d.effectiveScore, known: d.known })),
    });
    prev = r;
  }
  if (points.length === 0) return { points, direction: "NO_DATA", note: "No assessments stored for this idea." };
  if (points.length === 1) return { points, direction: "SINGLE", note: "One assessment. A trend needs at least two." };
  const last = points[points.length - 1];
  const direction = last.delta === null || last.delta === 0 ? "FLAT" : last.delta > 0 ? "UP" : "DOWN";
  return {
    points,
    direction,
    note: "Differences between runs come from changed inputs or configuration. They are not a forecast.",
  };
}
