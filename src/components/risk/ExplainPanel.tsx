"use client";

import React, { useState } from "react";
import { QUESTIONS, safeHttpsHref } from "@/app/dashboard/risk/api";
import type { ExplanationView } from "@/app/dashboard/risk/api";
import { OriginBadge } from "./Badges";

export function ExplainPanel({ busy, result, error, onAsk }: { busy: boolean; result: ExplanationView | null; error: string | null; onAsk: (question: string, text?: string) => void }) {
  const [q, setQ] = useState(QUESTIONS[0].id);
  const [text, setText] = useState("");
  const cls = "rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary";
  const byId = new Map((result?.evidence ?? []).map((e) => [e.id, e]));
  return (
    <section aria-labelledby="exp-h" className="rounded-xl border border-border bg-card p-4 space-y-3">
      <h2 id="exp-h" className="text-lg font-bold">Explanation</h2>
      <p className="text-xs text-muted-foreground">Scores come from the engine. The explanation only restates stored results and cites stored evidence. Statements without a citation are removed.</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onAsk(q, q === "FREE_TEXT" ? text : undefined);
        }}
      >
        <label className="text-sm font-medium">Question
          <select className={`${cls} block max-w-full`} value={q} onChange={(e) => setQ(e.target.value)}>
            {QUESTIONS.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}
          </select>
        </label>
        {q === "FREE_TEXT" && (
          <label className="text-sm font-medium">Your question
            <input className={`${cls} block w-72 max-w-full`} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} required />
          </label>
        )}
        <button disabled={busy} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-ring">
          {busy ? "Working..." : "Explain"}
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm">
            <OriginBadge origin={result.mode === "LLM" ? "AI_GENERATED" : "MEASURED"} />{" "}
            {result.mode === "LLM" ? "Wording written by an AI model and checked against stored evidence." : "Deterministic template built from the stored engine result."}
            {result.fallbackReason && <span className="text-muted-foreground"> Fallback reason: {result.fallbackReason}.</span>}
          </p>
          <p className="text-sm font-semibold">Engine score {result.engine.overallScore}, {result.engine.band.replace(/_/g, " ").toLowerCase()}. This number is MEASURED by the engine, not by AI.</p>
          <ul className="space-y-2">
            {result.statements.map((s, i) => (
              <li key={i} className="text-sm">
                <span className="inline-block rounded border border-border px-1.5 py-0.5 text-[10px] font-bold mr-2" title={result.labels[s.label]}>{s.label === "GENERATED" ? "AI/TEMPLATE TEXT" : "HISTORICAL FACT"}</span>
                {s.text}
                {s.evidenceIds.length > 0 && <span className="text-xs text-muted-foreground"> [{s.evidenceIds.join(", ")}]</span>}
              </li>
            ))}
          </ul>
          {result.droppedClaims > 0 && <p className="text-xs text-muted-foreground">{result.droppedClaims} model statement(s) were removed because they lacked valid citations.</p>}
          {result.evidence.length > 0 && (
            <div>
              <h3 className="text-sm font-bold">Citations</h3>
              <ol className="text-xs space-y-1">
                {[...byId.values()].map((e) => {
                  const href = safeHttpsHref(e.sourceUrl);
                  return <li key={e.id}><strong>[{e.id}]</strong> <OriginBadge origin={e.kind === "AI_GENERATED" ? "AI_GENERATED" : "MEASURED"} /> {e.text}{href && <> <a className="underline" href={href} target="_blank" rel="noopener noreferrer">source</a></>}</li>;
                })}
              </ol>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{result.disclaimer}</p>
        </div>
      )}
    </section>
  );
}
