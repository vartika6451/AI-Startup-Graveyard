import React from "react";
import { BAND_LABELS } from "@/lib/risk/types";
import type { RiskBand } from "@/lib/risk/types";
import { BAND_COLORS } from "@/app/dashboard/risk/api";

export function BandBadge({ band }: { band: RiskBand | null }) {
  if (!band) return <span className="inline-block rounded px-2 py-0.5 text-xs font-semibold bg-secondary text-foreground">Insufficient data</span>;
  const c = BAND_COLORS[band];
  return (
    <span className="inline-block rounded px-2 py-0.5 text-xs font-semibold" style={{ backgroundColor: c.bg, color: c.text }}>
      {BAND_LABELS[band]}
    </span>
  );
}

const ORIGIN_TEXT: Record<string, { text: string; help: string }> = {
  MEASURED: { text: "MEASURED", help: "Computed by a deterministic rule from the data you provided." },
  INFERRED: { text: "INFERRED", help: "Derived from patterns in stored data. Treat as a hypothesis." },
  AI_GENERATED: { text: "AI", help: "Written by an AI model. Not a measurement." },
};

/** Always prints the label so meaning never relies on colour. */
export function OriginBadge({ origin }: { origin: string }) {
  const o = ORIGIN_TEXT[origin] ?? { text: origin, help: "" };
  return (
    <span title={o.help} className="inline-block rounded border border-border px-1.5 py-0.5 text-[10px] font-bold tracking-wide bg-card text-foreground">
      {o.text}
    </span>
  );
}

export function Hypothetical() {
  return (
    <div role="note" className="rounded-lg border-2 border-dashed border-amber-600 bg-amber-50 text-amber-950 px-3 py-2 text-sm font-semibold">
      HYPOTHETICAL: this is a what-if run. It does not change the stored assessment and is not a prediction.
    </div>
  );
}
