"use client";

import React, { useState } from "react";
import { SCENARIO_OPTIONS } from "@/app/dashboard/risk/api";
import type { ScenarioView } from "@/app/dashboard/risk/api";
import { BAND_LABELS } from "@/lib/risk/types";
import { Hypothetical } from "./Badges";

export function ScenarioPanel({ scenarios, busy, onRun }: { scenarios: ScenarioView[]; busy: boolean; onRun: (kind: string, amount: number) => void }) {
  const [kind, setKind] = useState(SCENARIO_OPTIONS[0].kind);
  const [amount, setAmount] = useState("");
  const opt = SCENARIO_OPTIONS.find((o) => o.kind === kind) ?? SCENARIO_OPTIONS[0];
  const n = Number(amount);
  const cls = "rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary";
  return (
    <section aria-labelledby="scen-h" className="rounded-xl border border-border bg-card p-4 space-y-3">
      <h2 id="scen-h" className="text-lg font-bold">Scenario editor</h2>
      <Hypothetical />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (amount.trim() !== "" && Number.isFinite(n)) onRun(kind, n);
        }}
      >
        <label className="text-sm font-medium">What if
          <select className={`${cls} block`} value={kind} onChange={(e) => setKind(e.target.value)}>
            {SCENARIO_OPTIONS.map((o) => <option key={o.kind} value={o.kind}>{o.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Amount ({opt.unit})
          <input className={`${cls} block w-32`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <button disabled={busy} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-ring">
          {busy ? "Running..." : "Run what-if"}
        </button>
      </form>
      {scenarios.length === 0 ? (
        <p className="text-sm text-muted-foreground">No scenarios have been run for this assessment.</p>
      ) : (
        <ul className="space-y-2">
          {scenarios.map((s) => (
            <li key={s.id} className="rounded-lg border border-border p-3 text-sm">
              <p className="font-semibold">HYPOTHETICAL: {SCENARIO_OPTIONS.find((o) => o.kind === s.spec.kind)?.label ?? s.spec.kind}, {s.spec.amount}</p>
              {s.result.refused ? (
                <p>Not run: {s.result.reason}</p>
              ) : (
                <p>
                  Baseline {s.result.baseline.overallScore} ({BAND_LABELS[s.result.baseline.band]}) to what-if {s.result.scenario.overallScore} ({BAND_LABELS[s.result.scenario.band]}), change {s.result.delta > 0 ? "+" : ""}{s.result.delta}.
                </p>
              )}
              {s.result.assumptions.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{s.result.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
