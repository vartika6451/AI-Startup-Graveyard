"use client";

import React, { useState } from "react";

type Kind = "number" | "boolean";
interface Spec {
  section: string;
  key: string;
  label: string;
  kind: Kind;
  help: string;
}

/** A small subset of the engine input. Everything left blank stays unknown, never zero. */
const FIELDS: Spec[] = [
  { section: "market", key: "marketGrowthPct", label: "Market growth (% per year)", kind: "number", help: "Can be negative." },
  { section: "market", key: "validatedDemand", label: "Demand validated", kind: "boolean", help: "Have real customers confirmed the need?" },
  { section: "businessModel", key: "ltvCacRatio", label: "LTV to CAC ratio", kind: "number", help: "Lifetime value divided by acquisition cost." },
  { section: "businessModel", key: "monthlyRetentionPct", label: "Monthly retention (%)", kind: "number", help: "0 to 100." },
  { section: "competition", key: "competitorCount", label: "Competitors", kind: "number", help: "Count of known competitors." },
  { section: "financial", key: "cashOnHand", label: "Cash on hand (USD)", kind: "number", help: "Used with burn to compute runway." },
  { section: "financial", key: "monthlyBurn", label: "Monthly burn (USD)", kind: "number", help: "Net cash spent per month." },
  { section: "financial", key: "monthlyRevenue", label: "Monthly revenue (USD)", kind: "number", help: "" },
  { section: "execution", key: "teamSize", label: "Team size", kind: "number", help: "" },
  { section: "execution", key: "hasTechnicalLead", label: "Has a technical lead", kind: "boolean", help: "" },
  { section: "regulatory", key: "regulatedSector", label: "Regulated sector", kind: "boolean", help: "Health, finance, and similar." },
];

export function AssessmentForm({ busy, onSubmit }: { busy: boolean; onSubmit: (input: Record<string, unknown>) => void }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !text.trim()) {
      setErr("Idea name and description are required.");
      return;
    }
    const input: Record<string, Record<string, unknown> | string> = { ideaName: name.trim(), ideaText: text.trim() };
    for (const f of FIELDS) {
      const raw = (vals[`${f.section}.${f.key}`] ?? "").trim();
      if (raw === "") continue;
      let value: number | boolean;
      if (f.kind === "boolean") value = raw === "yes";
      else {
        value = Number(raw);
        if (!Number.isFinite(value)) {
          setErr(`${f.label} must be a number.`);
          return;
        }
      }
      const section = (input[f.section] ?? {}) as Record<string, unknown>;
      section[f.key] = { value, source: "USER_PROVIDED" };
      input[f.section] = section;
    }
    setErr(null);
    onSubmit(input);
  }

  const cls = "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary";
  return (
    <form onSubmit={submit} className="rounded-xl border border-border bg-card p-4 space-y-3" aria-describedby="risk-form-note">
      <h2 className="text-lg font-bold">New assessment</h2>
      <p id="risk-form-note" className="text-xs text-muted-foreground">Leave a field blank if you do not know it. Unknown values lower confidence and are never treated as safe or as zero.</p>
      <label className="block text-sm font-medium">Idea name
        <input className={cls} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label className="block text-sm font-medium">Description
        <textarea className={cls} rows={3} value={text} maxLength={5000} onChange={(e) => setText(e.target.value)} required />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => {
          const id = `rf-${f.section}-${f.key}`;
          const k = `${f.section}.${f.key}`;
          return (
            <div key={id}>
              <label htmlFor={id} className="block text-sm font-medium" title={f.help || undefined}>{f.label}</label>
              {f.kind === "boolean" ? (
                <select id={id} className={cls} value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })}>
                  <option value="">Unknown</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              ) : (
                <input id={id} className={cls} inputMode="decimal" value={vals[k] ?? ""} placeholder="Unknown" onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
              )}
            </div>
          );
        })}
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <button disabled={busy} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-ring">
        {busy ? "Scoring..." : "Run assessment"}
      </button>
    </form>
  );
}
