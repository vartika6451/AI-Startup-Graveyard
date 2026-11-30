"use client";

import React from "react";
import { DIMENSION_LABELS } from "@/lib/risk/types";
import { NEXT_STATUSES } from "@/app/dashboard/risk/api";
import type { SignalView } from "@/app/dashboard/risk/api";
import { OriginBadge } from "./Badges";

const SEV_STYLE: Record<string, string> = { LOW: "#4d7c0f", MEDIUM: "#b45309", HIGH: "#c2410c", CRITICAL: "#b91c1c" };

export function SignalsPanel({ signals, busyId, onStatus }: { signals: SignalView[]; busyId: string | null; onStatus: (id: string, status: string) => void }) {
  const critical = signals.filter((s) => s.severity === "CRITICAL" || s.severity === "HIGH");
  return (
    <section aria-labelledby="sig-h" className="rounded-xl border border-border bg-card p-4 space-y-3">
      <h2 id="sig-h" className="text-lg font-bold">Critical signals</h2>
      {critical.length === 0 ? (
        <p className="text-sm text-muted-foreground">No high or critical signals for this assessment.</p>
      ) : (
        <ul className="space-y-2">
          {critical.map((s) => (
            <li key={s.id} className="rounded-lg border border-border p-3 text-sm space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block rounded px-2 py-0.5 text-xs font-semibold text-white" style={{ backgroundColor: SEV_STYLE[s.severity] }}>{s.severity}</span>
                <OriginBadge origin={s.origin} />
                <span className="font-semibold">{s.title}</span>
              </div>
              <p className="text-xs text-muted-foreground">{DIMENSION_LABELS[s.dimension]}, status {s.status}</p>
              {NEXT_STATUSES[s.status].length > 0 && (
                <label className="text-xs font-medium">Update status
                  <select
                    className="ml-2 rounded border border-border bg-card px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={busyId === s.id}
                    value=""
                    onChange={(e) => e.target.value && onStatus(s.id, e.target.value)}
                  >
                    <option value="">Choose</option>
                    {NEXT_STATUSES[s.status].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
