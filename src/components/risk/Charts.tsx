/**
 * Dependency free SVG charts. UNCOMPILED and not browser tested. Every chart draws only the
 * data passed in (stored assessment results), exposes a title and description to assistive
 * technology, and offers the same numbers as a table. Empty data renders an empty state.
 * Colour is never the only carrier of meaning: values and band names are always printed.
 */
import React from "react";
import { barGeometry, bandCounts, radarGeometry, timelineGeometry, trendGeometry } from "@/lib/risk/chart-geometry";
import { BAND_LABELS, DIMENSION_LABELS } from "@/lib/risk/types";
import type { RiskBand, RiskDimension } from "@/lib/risk/types";
import { BAND_COLORS } from "@/app/dashboard/risk/api";

const W = 360;
const H = 240;
const AXIS = "var(--muted-foreground)";
const LINE = "var(--primary)";

function Frame(props: { id: string; title: string; description: string; children: React.ReactNode; table: React.ReactNode; empty?: string | null }) {
  const { id, title, description, children, table, empty } = props;
  return (
    <figure className="rounded-xl border border-border bg-card p-4 space-y-2">
      <figcaption id={`${id}-t`} className="text-sm font-semibold">{title}</figcaption>
      <p id={`${id}-d`} className="text-xs text-muted-foreground">{description}</p>
      {empty ? (
        <p className="text-sm text-muted-foreground py-8 text-center">{empty}</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t ${id}-d`} className="w-full h-auto max-h-72">
            {children}
          </svg>
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary rounded">Show data table</summary>
            <div className="overflow-x-auto mt-2">{table}</div>
          </details>
        </>
      )}
    </figure>
  );
}

function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <table className="w-full text-left">
      <thead>
        <tr>{head.map((h) => <th key={h} scope="col" className="pr-3 py-1 font-semibold">{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} className="pr-3 py-1">{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

interface DimLike {
  dimension: RiskDimension;
  effectiveScore: number;
  known: boolean;
  category: RiskBand | null;
}

/** 1. Radar of the eight dimension scores. Unknown dimensions have no vertex. */
export function RadarChart({ dimensions }: { dimensions: readonly DimLike[] }) {
  const g = radarGeometry(dimensions.map((d) => (d.known ? d.effectiveScore : null)), W / 2, H / 2, 82);
  const knownCount = dimensions.filter((d) => d.known).length;
  return (
    <Frame
      id="radar"
      title="Risk profile by dimension"
      description="Distance from the centre is the dimension risk score from 0 to 100. Dimensions without enough data have no point."
      empty={dimensions.length === 0 ? "No dimension data." : null}
      table={<Table head={["Dimension", "Score"]} rows={dimensions.map((d) => [DIMENSION_LABELS[d.dimension], d.known ? d.effectiveScore : "Insufficient data"])} />}
    >
      {g.rings.map((p, i) => <polygon key={i} points={p} fill="none" stroke={AXIS} strokeOpacity={0.3} />)}
      {g.axes.map((a, i) => (
        <g key={i}>
          <line x1={W / 2} y1={H / 2} x2={a.end.x} y2={a.end.y} stroke={AXIS} strokeOpacity={0.4} />
          <text x={a.label.x} y={a.label.y} fontSize="9" textAnchor="middle" fill="currentColor">{DIMENSION_LABELS[dimensions[i].dimension].split(" ")[0]}{a.known ? "" : " (n/a)"}</text>
        </g>
      ))}
      {g.polygon && <polygon points={g.polygon} fill={LINE} fillOpacity={0.25} stroke={LINE} strokeWidth={2} />}
      {g.axes.map((a, i) => a.point && (
        <circle key={i} cx={a.point.x} cy={a.point.y} r={4} fill={LINE}>
          <title>{`${DIMENSION_LABELS[dimensions[i].dimension]}: ${dimensions[i].effectiveScore}`}</title>
        </circle>
      ))}
      {knownCount > 0 && knownCount < 3 && <text x={W / 2} y={H - 4} fontSize="9" textAnchor="middle" fill="currentColor">Fewer than three dimensions have data, so no area is drawn.</text>}
    </Frame>
  );
}

/** 2. Distribution of dimension risk levels (count of dimensions per band). */
export function DistributionChart({ dimensions }: { dimensions: readonly DimLike[] }) {
  const counts = bandCounts(dimensions.filter((d) => d.known).map((d) => d.category));
  const max = Math.max(1, ...counts.map((c) => c.count));
  const bars = barGeometry(counts.map((c) => c.count), W, H, max);
  const total = counts.reduce((a, c) => a + c.count, 0);
  return (
    <Frame
      id="dist"
      title="Distribution of risk levels"
      description="How many scored dimensions fall in each risk level."
      empty={total === 0 ? "No scored dimensions." : null}
      table={<Table head={["Level", "Dimensions"]} rows={counts.map((c) => [BAND_LABELS[c.band], c.count])} />}
    >
      <line x1={28} y1={H - 28} x2={W - 28} y2={H - 28} stroke={AXIS} />
      {bars.map((b) => {
        const band = counts[b.index].band;
        return (
          <g key={band}>
            <rect x={b.x} y={b.y} width={b.width} height={b.height} fill={BAND_COLORS[band].bg}><title>{`${BAND_LABELS[band]}: ${b.value}`}</title></rect>
            <text x={b.x + b.width / 2} y={b.y - 4} fontSize="10" textAnchor="middle" fill="currentColor">{b.value}</text>
            <text x={b.x + b.width / 2} y={H - 14} fontSize="8" textAnchor="middle" fill="currentColor">{BAND_LABELS[band]}</text>
          </g>
        );
      })}
    </Frame>
  );
}

/** 3. Overall score across stored assessments of the same idea. */
export function TrendChart({ points }: { points: ReadonlyArray<{ createdAt: string; overallScore: number; comparable: boolean }> }) {
  const valid = points.filter((p) => Number.isFinite(Date.parse(p.createdAt)));
  const sorted = [...valid].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const g = trendGeometry(valid.map((p) => ({ time: Date.parse(p.createdAt), score: p.overallScore })), W, H);
  return (
    <Frame
      id="trend"
      title="Overall risk over time"
      description="Overall score of each stored assessment of this idea. Changes reflect changed inputs or configuration. This is not a forecast."
      empty={g.points.length === 0 ? "No assessment history." : null}
      table={<Table head={["Date", "Score", "Comparable with previous"]} rows={points.map((p) => [p.createdAt.slice(0, 10), p.overallScore, p.comparable ? "Yes" : "No, version changed"])} />}
    >
      {g.grid.map((l) => (
        <g key={l.value}>
          <line x1={28} x2={W - 28} y1={l.y} y2={l.y} stroke={AXIS} strokeOpacity={0.25} />
          <text x={4} y={l.y + 3} fontSize="8" fill="currentColor">{l.value}</text>
        </g>
      ))}
      {g.path && <path d={g.path} fill="none" stroke={LINE} strokeWidth={2} />}
      {g.points.map((p) => (
        <g key={p.index}>
          <circle cx={p.x} cy={p.y} r={4} fill={LINE} />
          <text x={p.x} y={p.y - 8} fontSize="9" textAnchor="middle" fill="currentColor">{Math.round(sorted[p.index].overallScore)}</text>
          <title>{`${sorted[p.index].createdAt.slice(0, 10)}: ${sorted[p.index].overallScore}`}</title>
        </g>
      ))}
    </Frame>
  );
}

/** 4. Dimension scores side by side. */
export function CategoryComparisonChart({ dimensions }: { dimensions: readonly DimLike[] }) {
  const bars = barGeometry(dimensions.map((d) => (d.known ? d.effectiveScore : null)), W, H, 100);
  return (
    <Frame
      id="cat"
      title="Category comparison"
      description="Risk score from 0 to 100 for each dimension. Missing bars mean insufficient data."
      empty={dimensions.length === 0 ? "No dimension data." : null}
      table={<Table head={["Dimension", "Score", "Level"]} rows={dimensions.map((d) => [DIMENSION_LABELS[d.dimension], d.known ? d.effectiveScore : "Insufficient data", d.category ? BAND_LABELS[d.category] : "Unknown"])} />}
    >
      <line x1={28} y1={H - 28} x2={W - 28} y2={H - 28} stroke={AXIS} />
      {bars.map((b) => {
        const d = dimensions[b.index];
        const color = d.category ? BAND_COLORS[d.category].bg : "#475569";
        return (
          <g key={d.dimension}>
            <rect x={b.x} y={b.y} width={b.width} height={b.height} fill={color}><title>{`${DIMENSION_LABELS[d.dimension]}: ${d.effectiveScore}`}</title></rect>
            <text x={b.x + b.width / 2} y={b.y - 4} fontSize="9" textAnchor="middle" fill="currentColor">{Math.round(d.effectiveScore)}</text>
          </g>
        );
      })}
      {dimensions.map((d, i) => {
        const slot = (W - 56) / dimensions.length;
        return <text key={d.dimension} x={28 + slot * i + slot / 2} y={H - 14} fontSize="7" textAnchor="middle" fill="currentColor">{DIMENSION_LABELS[d.dimension].split(" ")[0]}</text>;
      })}
    </Frame>
  );
}

const SEV_COLOR: Record<string, string> = { LOW: "#4d7c0f", MEDIUM: "#b45309", HIGH: "#c2410c", CRITICAL: "#b91c1c" };

/** 5. Signals placed by detection time and severity. */
export function SignalTimelineChart({ signals }: { signals: ReadonlyArray<{ title: string; severity: string; detectedAt: string; status: string }> }) {
  const rows = signals.map((s) => ({ time: Date.parse(s.detectedAt), severity: s.severity }));
  const marks = timelineGeometry(rows, W);
  const laneY = (lane: number) => H - 40 - lane * 45;
  return (
    <Frame
      id="timeline"
      title="Signal timeline"
      description="Risk signals by detection time. Higher rows are more severe."
      empty={marks.length === 0 ? "No signals were detected." : null}
      table={<Table head={["Detected", "Severity", "Status", "Signal"]} rows={signals.map((s) => [s.detectedAt.slice(0, 10), s.severity, s.status, s.title])} />}
    >
      {["Low", "Medium", "High", "Critical"].map((n, lane) => (
        <g key={n}>
          <line x1={28} x2={W - 28} y1={laneY(lane)} y2={laneY(lane)} stroke={AXIS} strokeOpacity={0.25} />
          <text x={4} y={laneY(lane) - 3} fontSize="8" fill="currentColor">{n}</text>
        </g>
      ))}
      {marks.map((m) => {
        const s = signals[m.index];
        return (
          <circle key={m.index} cx={m.x} cy={laneY(m.lane)} r={6} fill={SEV_COLOR[s.severity] ?? "#475569"}>
            <title>{`${s.severity}: ${s.title} (${s.status})`}</title>
          </circle>
        );
      })}
    </Frame>
  );
}

export interface ScenarioPoint {
  label: string;
  baseline: number;
  scenario: number;
}

/** 6. Baseline against each hypothetical scenario. Hypothetical results only. */
export function ScenarioComparisonChart({ rows }: { rows: readonly ScenarioPoint[] }) {
  const flat = rows.flatMap((r) => [r.baseline, r.scenario]);
  const bars = barGeometry(flat, W, H, 100);
  return (
    <Frame
      id="scen"
      title="Scenario comparison (hypothetical)"
      description="Left bar is the stored baseline score, right bar is the what-if score. What-if results are not predictions."
      empty={rows.length === 0 ? "Run a scenario to compare." : null}
      table={<Table head={["Scenario", "Baseline", "What-if"]} rows={rows.map((r) => [r.label, r.baseline, r.scenario])} />}
    >
      <line x1={28} y1={H - 28} x2={W - 28} y2={H - 28} stroke={AXIS} />
      {bars.map((b) => {
        const isScenario = b.index % 2 === 1;
        return (
          <g key={b.index}>
            <rect x={b.x} y={b.y} width={b.width} height={b.height} fill={isScenario ? "#b45309" : "#1d4ed8"} stroke={isScenario ? "currentColor" : "none"} strokeDasharray={isScenario ? "3 2" : undefined}>
              <title>{`${rows[Math.floor(b.index / 2)].label} ${isScenario ? "what-if" : "baseline"}: ${b.value}`}</title>
            </rect>
            <text x={b.x + b.width / 2} y={b.y - 4} fontSize="9" textAnchor="middle" fill="currentColor">{Math.round(b.value)}</text>
          </g>
        );
      })}
      {rows.map((r, i) => {
        const slot = (W - 56) / (rows.length * 2);
        return <text key={i} x={28 + slot * (i * 2 + 1)} y={H - 14} fontSize="7" textAnchor="middle" fill="currentColor">{r.label.slice(0, 14)}</text>;
      })}
    </Frame>
  );
}
