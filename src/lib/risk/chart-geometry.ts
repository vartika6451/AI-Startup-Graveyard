/**
 * Pure data-to-geometry helpers for the dependency-free SVG charts. No React, no DOM.
 * Every helper takes real values and returns coordinates. Missing data yields empty output,
 * never invented points. Scores are on a 0 to 100 scale.
 */
import { BANDS } from "./types.ts";
import type { RiskBand } from "./types.ts";

export interface Pt {
  x: number;
  y: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Linear map. A zero width domain maps to the middle of the range. */
export function scaleLinear(v: number, d0: number, d1: number, r0: number, r1: number): number {
  if (d1 === d0) return r2((r0 + r1) / 2);
  return r2(r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));
}

/** Point on a circle. Axis 0 points up, axes run clockwise. */
export function polar(cx: number, cy: number, radius: number, index: number, count: number): Pt {
  const angle = (2 * Math.PI * index) / count - Math.PI / 2;
  return { x: r2(cx + radius * Math.cos(angle)), y: r2(cy + radius * Math.sin(angle)) };
}

export interface RadarGeometry {
  axes: Array<{ end: Pt; label: Pt; known: boolean; point: Pt | null }>;
  rings: string[];
  /** Polygon through the known axes only. Empty when fewer than 3 axes are known. */
  polygon: string;
}

/** `values` has one entry per axis, null when that dimension is unknown. Range 0 to 100. */
export function radarGeometry(values: ReadonlyArray<number | null>, cx: number, cy: number, radius: number, ringCount = 4): RadarGeometry {
  const n = values.length;
  if (n === 0) return { axes: [], rings: [], polygon: "" };
  const axes = values.map((v, i) => {
    const known = typeof v === "number" && Number.isFinite(v);
    return {
      end: polar(cx, cy, radius, i, n),
      label: polar(cx, cy, radius + 18, i, n),
      known,
      point: known ? polar(cx, cy, (clamp(v as number, 0, 100) / 100) * radius, i, n) : null,
    };
  });
  const rings: string[] = [];
  for (let k = 1; k <= ringCount; k++) {
    const rr = (radius * k) / ringCount;
    rings.push(Array.from({ length: n }, (_, i) => polar(cx, cy, rr, i, n)).map((p) => `${p.x},${p.y}`).join(" "));
  }
  const pts = axes.filter((a) => a.point).map((a) => a.point as Pt);
  return { axes, rings, polygon: pts.length >= 3 ? pts.map((p) => `${p.x},${p.y}`).join(" ") : "" };
}

export interface TrendGeometry {
  points: Array<Pt & { index: number }>;
  /** SVG path, empty for fewer than two points. */
  path: string;
  /** y coordinate of horizontal grid lines at 0, 25, 50, 75, 100. */
  grid: Array<{ value: number; y: number }>;
}

/** Points are placed in the order given by time. Equal times share an x. A single point is centred. */
export function trendGeometry(rows: ReadonlyArray<{ time: number; score: number }>, w: number, h: number, pad = 28): TrendGeometry {
  const grid = [0, 25, 50, 75, 100].map((value) => ({ value, y: scaleLinear(value, 0, 100, h - pad, pad) }));
  if (rows.length === 0) return { points: [], path: "", grid };
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  const t0 = sorted[0].time;
  const t1 = sorted[sorted.length - 1].time;
  const points = sorted.map((r, index) => ({
    index,
    x: sorted.length === 1 ? r2(w / 2) : scaleLinear(r.time, t0, t1, pad, w - pad),
    y: scaleLinear(clamp(r.score, 0, 100), 0, 100, h - pad, pad),
  }));
  const path = points.length >= 2 ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ") : "";
  return { points, path, grid };
}

export interface Bar {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
}

/** Vertical bars for values on a fixed 0 to max scale. Negative and non finite values are skipped. */
export function barGeometry(values: ReadonlyArray<number | null>, w: number, h: number, max: number, pad = 28): Bar[] {
  const n = values.length;
  if (n === 0 || max <= 0) return [];
  const slot = (w - pad * 2) / n;
  const width = r2(Math.max(2, slot * 0.6));
  const bars: Bar[] = [];
  values.forEach((v, index) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return;
    const height = r2(((Math.min(v, max)) / max) * (h - pad * 2));
    bars.push({ index, x: r2(pad + slot * index + (slot - width) / 2), y: r2(h - pad - height), width, height, value: v });
  });
  return bars;
}

/** Counts per band in the fixed band order. Unknown band strings are ignored. */
export function bandCounts(bands: ReadonlyArray<string | null | undefined>): Array<{ band: RiskBand; count: number }> {
  const counts: Record<string, number> = {};
  for (const b of bands) if (b && (BANDS as readonly string[]).includes(b)) counts[b] = (counts[b] ?? 0) + 1;
  return BANDS.map((band) => ({ band, count: counts[band] ?? 0 }));
}

export interface TimelineMark {
  index: number;
  x: number;
  /** 0 to 3 lane from severity so marks at the same time do not overlap. */
  lane: number;
}

const LANES: Record<string, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

/** Places signals by detection time. A single time is centred. Unparseable times are skipped. */
export function timelineGeometry(rows: ReadonlyArray<{ time: number; severity: string }>, w: number, pad = 28): TimelineMark[] {
  const valid = rows.map((r, index) => ({ ...r, index })).filter((r) => Number.isFinite(r.time));
  if (valid.length === 0) return [];
  const t0 = Math.min(...valid.map((r) => r.time));
  const t1 = Math.max(...valid.map((r) => r.time));
  return valid.map((r) => ({ index: r.index, x: t1 === t0 ? r2(w / 2) : scaleLinear(r.time, t0, t1, pad, w - pad), lane: LANES[r.severity] ?? 0 }));
}
