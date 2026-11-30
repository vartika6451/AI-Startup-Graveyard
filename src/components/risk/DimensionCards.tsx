import React from "react";
import { DIMENSION_LABELS } from "@/lib/risk/types";
import type { DimensionView } from "@/app/dashboard/risk/api";
import { pct, safeHttpsHref } from "@/app/dashboard/risk/api";
import { BandBadge, OriginBadge } from "./Badges";

export function DimensionCard({ d }: { d: DimensionView }) {
  const name = DIMENSION_LABELS[d.dimension];
  return (
    <article className="rounded-xl border border-border bg-card p-4 space-y-2" aria-labelledby={`dim-${d.dimension}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 id={`dim-${d.dimension}`} className="font-semibold">{name}</h3>
        <BandBadge band={d.category} />
      </div>
      <p className="text-2xl font-bold" title="Risk score from 0 to 100. Higher means riskier.">
        {d.known ? d.effectiveScore : "Unavailable"}
        {d.known && <span className="text-xs font-normal text-muted-foreground"> / 100</span>}
      </p>
      <p className="text-xs text-muted-foreground" title="Confidence reflects how much of the needed data was provided and how reliable its source is.">
        Confidence {pct(d.confidence)}, data completeness {pct(d.dataCompleteness)}
      </p>
      {!d.known && <p className="text-sm">Not enough data to score this dimension. The overall score uses a cautious placeholder for it.</p>}
      {d.indicators.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide">Why</h4>
          <ul className="text-sm space-y-1">
            {d.indicators.map((i) => (
              <li key={i.code}><OriginBadge origin={i.origin} /> {i.label} (+{i.points})</li>
            ))}
          </ul>
        </div>
      )}
      {d.evidence.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide">Evidence</h4>
          <ul className="text-sm list-disc pl-5">
            {d.evidence.map((e, i) => {
              const href = safeHttpsHref(e.sourceUrl);
              return <li key={i}>{e.note}{href && <> <a className="underline" href={href} target="_blank" rel="noopener noreferrer">source</a></>}</li>;
            })}
          </ul>
        </div>
      )}
      {d.warnings.length > 0 && <ul className="text-xs text-muted-foreground list-disc pl-5">{d.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      {d.mitigation.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide">Recommendations</h4>
          <ul className="text-sm space-y-1">{d.mitigation.map((m, i) => <li key={i}><OriginBadge origin={m.origin} /> {m.text}</li>)}</ul>
        </div>
      )}
      {d.missingInputs.length > 0 && <p className="text-xs">{d.known ? "Unknown inputs assumed worst case. Providing them would improve confidence" : "Would improve confidence"}: {d.missingInputs.join(", ")}</p>}
    </article>
  );
}
