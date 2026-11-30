"use client";

/**
 * Risk dashboard. UNCOMPILED and not browser tested. All numbers come from the API (stored
 * engine results). The client never computes a score. Text is rendered as React text.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BAND_LABELS, BANDS, DIMENSIONS, DIMENSION_LABELS } from "@/lib/risk/types";
import { AssessmentForm } from "@/components/risk/AssessmentForm";
import { BandBadge, OriginBadge } from "@/components/risk/Badges";
import { CategoryComparisonChart, DistributionChart, RadarChart, ScenarioComparisonChart, SignalTimelineChart, TrendChart } from "@/components/risk/Charts";
import { DimensionCard } from "@/components/risk/DimensionCards";
import { ExplainPanel } from "@/components/risk/ExplainPanel";
import { ScenarioPanel } from "@/components/risk/ScenarioPanel";
import { SignalsPanel } from "@/components/risk/SignalsPanel";
import { SkeletonBlock } from "@/components/risk/Skeleton";
import { api, downloadReport, errorText, fmtDate, pct, SCENARIO_OPTIONS } from "./api";
import type { AssessmentView, ExplanationView, ScenarioView, SignalView, SummaryView, TrendView } from "./api";

export default function RiskClient() {
  const [list, setList] = useState<SummaryView[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<AssessmentView | null>(null);
  const [signals, setSignals] = useState<SignalView[]>([]);
  const [trend, setTrend] = useState<TrendView | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioView[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [signalBusy, setSignalBusy] = useState<string | null>(null);
  const [explainBusy, setExplainBusy] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<ExplanationView | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [histSearch, setHistSearch] = useState("");
  const [histBand, setHistBand] = useState("");
  const [dimSearch, setDimSearch] = useState("");
  const [dimLevel, setDimLevel] = useState("");

  const loadList = useCallback(async (signal?: AbortSignal) => {
    try {
      const r = await api.list(signal);
      setList(r.data);
      setListError(null);
      return r.data;
    } catch (e) {
      const m = errorText(e);
      if (m) setListError(m);
      return null;
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    void loadList(ac.signal).then((rows) => {
      if (rows && rows.length > 0) setSelected((cur) => cur ?? rows[0].id);
    });
    return () => ac.abort();
  }, [loadList]);

  useEffect(() => {
    if (!selected) return;
    const ac = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    setExplanation(null);
    Promise.all([api.get(selected, ac.signal), api.signals(selected, ac.signal), api.trend(selected, ac.signal), api.scenarios(selected, ac.signal)])
      .then(([a, s, t, sc]) => {
        setAssessment(a);
        setSignals(s.data);
        setTrend(t);
        setScenarios(sc.data);
        setDetailLoading(false);
      })
      .catch((e) => {
        const m = errorText(e);
        if (m) {
          setDetailError(m);
          setDetailLoading(false);
        }
      });
    return () => ac.abort();
  }, [selected]);

  const filteredList = useMemo(() => {
    const q = histSearch.trim().toLowerCase();
    return (list ?? []).filter((r) => (!q || r.ideaName.toLowerCase().includes(q)) && (!histBand || r.band === histBand));
  }, [list, histSearch, histBand]);

  const dims = useMemo(() => {
    const q = dimSearch.trim().toLowerCase();
    return (assessment?.result.dimensions ?? []).filter((d) => {
      if (dimLevel && d.category !== dimLevel) return false;
      if (!q) return true;
      return DIMENSION_LABELS[d.dimension].toLowerCase().includes(q) || d.indicators.some((i) => i.label.toLowerCase().includes(q));
    });
  }, [assessment, dimSearch, dimLevel]);

  const topFactors = useMemo(() => {
    const rows = (assessment?.result.dimensions ?? []).flatMap((d) => d.indicators.map((i) => ({ ...i, dimension: d.dimension })));
    return rows.sort((a, b) => b.points - a.points || a.code.localeCompare(b.code)).slice(0, 5);
  }, [assessment]);

  const scenarioRows = useMemo(
    () =>
      scenarios.flatMap((s) =>
        s.result.refused ? [] : [{ label: SCENARIO_OPTIONS.find((o) => o.kind === s.spec.kind)?.label ?? s.spec.kind, baseline: s.result.baseline.overallScore, scenario: s.result.scenario.overallScore }],
      ),
    [scenarios],
  );

  async function create(input: Record<string, unknown>) {
    setCreating(true);
    setActionError(null);
    try {
      const r = await api.create(input);
      await loadList();
      setShowForm(false);
      setSelected(r.assessment.id);
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setCreating(false);
    }
  }

  async function runScenario(kind: string, amount: number) {
    if (!selected) return;
    setScenarioBusy(true);
    setActionError(null);
    try {
      const s = await api.runScenario(selected, { kind, amount });
      setScenarios((cur) => [s, ...cur]);
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setScenarioBusy(false);
    }
  }

  async function setStatus(id: string, status: string) {
    setSignalBusy(id);
    setActionError(null);
    try {
      const s = await api.setSignalStatus(id, status);
      setSignals((cur) => cur.map((x) => (x.id === id ? s : x)));
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setSignalBusy(null);
    }
  }

  async function explain(question: string, text?: string) {
    if (!selected) return;
    setExplainBusy(true);
    setExplainError(null);
    try {
      setExplanation(await api.explain(selected, question, text));
    } catch (e) {
      setExplainError(errorText(e));
    } finally {
      setExplainBusy(false);
    }
  }

  async function report() {
    if (!selected) return;
    setReportBusy(true);
    setActionError(null);
    try {
      await downloadReport(selected);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The report could not be created.");
    } finally {
      setReportBusy(false);
    }
  }

  const cls = "rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary";
  const r = assessment?.result;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Predictive Risk Assessment</h1>
          <p className="text-sm text-muted-foreground">A heuristic risk index from 0 to 100. It is not a probability of failure and has not been validated against held out outcomes.</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)} aria-expanded={showForm} className="px-4 py-2 rounded-lg border border-border bg-card text-sm font-semibold hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-primary">
          {showForm ? "Close form" : "New assessment"}
        </button>
      </header>

      {actionError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">{actionError}</p>}
      {showForm && <AssessmentForm busy={creating} onSubmit={create} />}

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside aria-labelledby="hist-h" className="space-y-3">
          <h2 id="hist-h" className="text-lg font-bold">Assessment history</h2>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="hist-q">Search assessments</label>
            <input id="hist-q" className={`${cls} w-full`} placeholder="Search by idea name" value={histSearch} onChange={(e) => setHistSearch(e.target.value)} />
          </div>
          <label className="sr-only" htmlFor="hist-b">Filter by level</label>
          <select id="hist-b" className={`${cls} w-full`} value={histBand} onChange={(e) => setHistBand(e.target.value)}>
            <option value="">All levels</option>
            {BANDS.map((b) => <option key={b} value={b}>{BAND_LABELS[b]}</option>)}
          </select>
          {list === null && !listError && <div aria-busy="true"><SkeletonBlock className="h-16 mb-2" /><SkeletonBlock className="h-16" /></div>}
          {listError && <p role="alert" className="text-sm">{listError}</p>}
          {list && list.length === 0 && <p className="text-sm text-muted-foreground">No assessments yet. Use New assessment to score an idea.</p>}
          {list && list.length > 0 && filteredList.length === 0 && <p className="text-sm text-muted-foreground">No assessments match the filter.</p>}
          <ul className="space-y-2">
            {filteredList.map((a) => (
              <li key={a.id}>
                <button
                  onClick={() => setSelected(a.id)}
                  aria-current={a.id === selected ? "true" : undefined}
                  className={`w-full text-left rounded-lg border p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary ${a.id === selected ? "border-primary bg-secondary" : "border-border bg-card hover:bg-secondary"}`}
                >
                  <span className="block font-semibold truncate">{a.ideaName}</span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">{fmtDate(a.createdAt)} <BandBadge band={a.band} /> {a.overallScore}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="space-y-6 min-w-0">
          {!selected && list && list.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">Nothing to show yet. Run an assessment to see scores, charts and signals.</p>
          )}
          {detailLoading && (
            <div aria-busy="true" aria-live="polite">
              <span className="sr-only">Loading assessment</span>
              <SkeletonBlock className="h-32 mb-4" />
              <div className="grid gap-4 md:grid-cols-2"><SkeletonBlock className="h-64" /><SkeletonBlock className="h-64" /></div>
            </div>
          )}
          {detailError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">{detailError}</p>}

          {!detailLoading && !detailError && assessment && r && (
            <>
              <section aria-labelledby="ov-h" className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id="ov-h" className="text-lg font-bold">{assessment.ideaName}</h2>
                  <button onClick={report} disabled={reportBusy} className="px-3 py-2 rounded-lg border border-border bg-card text-sm font-semibold hover:bg-secondary disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary">
                    {reportBusy ? "Preparing..." : "Download PDF report"}
                  </button>
                </div>
                <dl className="grid gap-4 grid-cols-2 md:grid-cols-5">
                  <div><dt className="text-xs text-muted-foreground" title="Weighted heuristic risk index. Higher is riskier.">Overall score</dt><dd className="text-3xl font-bold">{r.overallScore}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Risk category</dt><dd><BandBadge band={r.band} /></dd></div>
                  <div><dt className="text-xs text-muted-foreground" title="How reliable the inputs are and how much of the needed data was provided.">Confidence</dt><dd className="text-xl font-semibold">{pct(r.confidence)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground" title="Share of expected inputs that were provided.">Data completeness</dt><dd className="text-xl font-semibold">{pct(r.completeness)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Latest assessment</dt><dd className="text-xl font-semibold">{fmtDate(assessment.createdAt)}</dd></div>
                </dl>
                {r.unknownDimensions.length > 0 && <p className="text-sm">Unknown dimensions: {r.unknownDimensions.map((d) => DIMENSION_LABELS[d]).join(", ")}. A cautious placeholder is used for them.</p>}
                <p className="text-xs text-muted-foreground">{r.disclaimer} Algorithm {r.algorithmVersion}, config {r.configVersion}.</p>
              </section>

              <section aria-labelledby="ch-h" className="space-y-3">
                <h2 id="ch-h" className="text-lg font-bold">Charts</h2>
                <div className="grid gap-4 md:grid-cols-2">
                  <RadarChart dimensions={r.dimensions} />
                  <CategoryComparisonChart dimensions={r.dimensions} />
                  <DistributionChart dimensions={r.dimensions} />
                  <TrendChart points={trend?.points ?? []} />
                  <SignalTimelineChart signals={signals} />
                  <ScenarioComparisonChart rows={scenarioRows} />
                </div>
                {trend && <p className="text-xs text-muted-foreground">{trend.note}</p>}
              </section>

              <section aria-labelledby="top-h" className="rounded-xl border border-border bg-card p-4 space-y-2">
                <h2 id="top-h" className="text-lg font-bold">Top risk factors</h2>
                {topFactors.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No risk factors were triggered by the data provided.</p>
                ) : (
                  <ol className="list-decimal pl-5 text-sm space-y-1">
                    {topFactors.map((f) => <li key={`${f.dimension}-${f.code}`}><OriginBadge origin={f.origin} /> {f.label} <span className="text-muted-foreground">({DIMENSION_LABELS[f.dimension]}, +{f.points} points)</span></li>)}
                  </ol>
                )}
              </section>

              <SignalsPanel signals={signals} busyId={signalBusy} onStatus={setStatus} />

              <section aria-labelledby="rec-h" className="rounded-xl border border-border bg-card p-4 space-y-2">
                <h2 id="rec-h" className="text-lg font-bold">Recommended actions</h2>
                {!assessment.roadmap || assessment.roadmap.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No actions were recommended.</p>
                ) : (
                  <ul className="text-sm space-y-1">
                    {assessment.roadmap.map((m, i) => <li key={i}><strong>{m.phase}</strong> <OriginBadge origin={m.origin} /> {m.text} <span className="text-muted-foreground">({DIMENSION_LABELS[m.dimension]})</span></li>)}
                  </ul>
                )}
              </section>

              <section aria-labelledby="hc-h" className="rounded-xl border border-border bg-card p-4 space-y-2">
                <h2 id="hc-h" className="text-lg font-bold">Historical comparisons</h2>
                {!assessment.history || assessment.history.empty ? (
                  <p className="text-sm text-muted-foreground">No comparable startups were found in the stored data, so no historical adjustment was made.</p>
                ) : (
                  <>
                    <p className="text-sm">{assessment.history.comparableCount} comparable startups, {assessment.history.failedCount} shut down{assessment.history.topFailedSimilarity !== null && <>, highest similarity among shut down cases {pct(assessment.history.topFailedSimilarity)}</>}.</p>
                    <ul className="text-sm list-disc pl-5">{assessment.history.patterns.map((p, i) => <li key={i}>{p.summary}</li>)}</ul>
                    {assessment.history.differences.length > 0 && <ul className="text-xs list-disc pl-5">{assessment.history.differences.map((d, i) => <li key={i}>{d.note}</li>)}</ul>}
                    {assessment.history.conflicts.length > 0 && <ul className="text-xs list-disc pl-5">{assessment.history.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>}
                  </>
                )}
                {assessment.history && assessment.history.limitations.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide">Limitations</h3>
                    <ul className="text-xs text-muted-foreground list-disc pl-5">{assessment.history.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">Similarity to a past startup is not causation and does not predict an outcome.</p>
              </section>

              <section aria-labelledby="dc-h" className="space-y-3">
                <h2 id="dc-h" className="text-lg font-bold">Risk by dimension</h2>
                <div className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor="dim-q">Search dimensions and factors</label>
                  <input id="dim-q" className={cls} placeholder="Search dimensions or factors" value={dimSearch} onChange={(e) => setDimSearch(e.target.value)} />
                  <label className="sr-only" htmlFor="dim-l">Filter by level</label>
                  <select id="dim-l" className={cls} value={dimLevel} onChange={(e) => setDimLevel(e.target.value)}>
                    <option value="">All levels</option>
                    {BANDS.map((b) => <option key={b} value={b}>{BAND_LABELS[b]}</option>)}
                  </select>
                </div>
                {dims.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No dimensions match the filter.</p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">{dims.map((d) => <DimensionCard key={d.dimension} d={d} />)}</div>
                )}
                <p className="text-xs text-muted-foreground">{DIMENSIONS.length} dimensions are scored independently, then combined with fixed weights.</p>
              </section>

              <ScenarioPanel scenarios={scenarios} busy={scenarioBusy} onRun={runScenario} />
              <ExplainPanel busy={explainBusy} result={explanation} error={explainError} onAsk={explain} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
