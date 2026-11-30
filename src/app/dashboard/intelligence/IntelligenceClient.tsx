"use client";

/**
 * Startup Intelligence dashboard. UNCOMPILED and not browser tested (no node_modules in the
 * authoring sandbox). All API text is rendered as React text. No dangerouslySetInnerHTML,
 * no remote images or logos.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Search, X, RotateCcw, Scale, Download, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import {
  BUSINESS_MODEL_TYPES, FUNDING_STAGES, INDUSTRIES, OUTCOMES,
} from "@/lib/intelligence/taxonomy";
import {
  UNAVAILABLE, apiJson, errorText, label, money, safeHttpsHref, show,
} from "./api";
import type {
  CompetitorItem, ComparisonResult, DetailResponse, MatchResponse, SavedItem, SearchResponse, StartupView,
} from "./api";

const TABS = [
  { id: "search", name: "Search" },
  { id: "similar", name: "Similar Startups" },
  { id: "competitors", name: "Competitors" },
  { id: "models", name: "Business Models" },
  { id: "outcomes", name: "Outcomes" },
  { id: "evidence", name: "Evidence" },
  { id: "saved", name: "Saved Comparisons" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const SORTS = [
  ["relevance", "Relevance"], ["name_asc", "Name A to Z"], ["name_desc", "Name Z to A"],
  ["founded_desc", "Newest founded"], ["founded_asc", "Oldest founded"],
  ["funding_desc", "Most funding"], ["funding_asc", "Least funding"],
] as const;

const field = "w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary";
const btn = "px-4 py-2 rounded-lg border border-border bg-card text-sm font-semibold hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50";
const btnPrimary = "px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50";

function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-24 rounded-xl border border-border bg-card/40 animate-pulse" />
      ))}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-12 text-center border border-dashed border-border rounded-xl text-sm text-muted-foreground">{children}</div>;
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-border bg-secondary/50 uppercase tracking-wide">{children}</span>;
}

export default function IntelligenceClient() {
  const [tab, setTab] = useState<TabId>("search");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  // Search state
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("");
  const [outcome, setOutcome] = useState("");
  const [fundingStage, setFundingStage] = useState("");
  const [businessModel, setBusinessModel] = useState("");
  const [country, setCountry] = useState("");
  const [sort, setSort] = useState("relevance");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  // Selection
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Similar
  const [ideaName, setIdeaName] = useState("");
  const [ideaText, setIdeaText] = useState("");
  const [match, setMatch] = useState<MatchResponse | null>(null);
  const [matching, setMatching] = useState(false);

  // Competitors
  const [competitors, setCompetitors] = useState<CompetitorItem[] | null>(null);
  const [competitorsLoading, setCompetitorsLoading] = useState(false);

  // Comparison and saved
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [saved, setSaved] = useState<SavedItem[] | null>(null);
  const [savedLoading, setSavedLoading] = useState(false);

  const fail = useCallback((e: unknown) => {
    const t = errorText(e);
    if (t) setError(t);
  }, []);

  // Search runs when query, filters, sort or page change. Debounced for typing.
  const searchAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    const timer = setTimeout(async () => {
      searchAbort.current?.abort();
      const ctl = new AbortController();
      searchAbort.current = ctl;
      const params = new URLSearchParams();
      const entries: Array<[string, string]> = [
        ["q", q.trim()], ["industry", industry], ["outcome", outcome], ["fundingStage", fundingStage],
        ["businessModel", businessModel], ["country", country.trim()], ["sort", sort], ["page", String(page)], ["pageSize", "12"],
      ];
      for (const [k, v] of entries) if (v) params.set(k, v);
      setSearching(true);
      setError("");
      try {
        const res = await apiJson<SearchResponse>(`/api/startups/search?${params.toString()}`, { signal: ctl.signal });
        setResults(res);
        setStatus(`${res.total} startup${res.total === 1 ? "" : "s"} found.`);
      } catch (e) {
        fail(e);
      } finally {
        if (!ctl.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [q, industry, outcome, fundingStage, businessModel, country, sort, page, fail]);

  // Debounced autocomplete.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await apiJson<{ data: string[] }>(`/api/intelligence/suggestions?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        setSuggestions(res.data);
      } catch {
        setSuggestions([]);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const resetFilters = () => {
    setIndustry(""); setOutcome(""); setFundingStage(""); setBusinessModel(""); setCountry(""); setSort("relevance"); setPage(1);
  };

  const selectStartup = async (id: string, goTo?: TabId) => {
    setSelectedId(id);
    setDetail(null);
    setCompetitors(null);
    setDetailLoading(true);
    setError("");
    try {
      setDetail(await apiJson<DetailResponse>(`/api/startups/${encodeURIComponent(id)}`));
      if (goTo) setTab(goTo);
      setStatus("Startup details loaded.");
    } catch (e) {
      fail(e);
    } finally {
      setDetailLoading(false);
    }
  };

  const runMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setMatching(true);
    setError("");
    setMatch(null);
    try {
      const res = await apiJson<MatchResponse>("/api/intelligence/match", {
        method: "POST",
        body: JSON.stringify({ name: ideaName, description: ideaText }),
      });
      setMatch(res);
      setStatus(`${res.results.length} similar startup${res.results.length === 1 ? "" : "s"} found.`);
    } catch (err) {
      fail(err);
    } finally {
      setMatching(false);
    }
  };

  const loadCompetitors = async () => {
    if (!selectedId) return;
    setCompetitorsLoading(true);
    setError("");
    try {
      const res = await apiJson<{ competitors: CompetitorItem[] }>("/api/intelligence/competitors", {
        method: "POST",
        body: JSON.stringify({ startupId: selectedId }),
      });
      setCompetitors(res.competitors);
      setStatus(`${res.competitors.length} related startup${res.competitors.length === 1 ? "" : "s"} listed.`);
    } catch (e) {
      fail(e);
    } finally {
      setCompetitorsLoading(false);
    }
  };

  const runCompare = async (save: boolean) => {
    setComparing(true);
    setError("");
    try {
      const res = await apiJson<{ comparison: ComparisonResult; saved: SavedItem | null }>("/api/intelligence/compare", {
        method: "POST",
        body: JSON.stringify({ ids: compareIds, save }),
      });
      setComparison(res.comparison);
      setStatus(save ? "Comparison saved." : "Comparison ready.");
      if (save) setSaved(null);
    } catch (e) {
      fail(e);
    } finally {
      setComparing(false);
    }
  };

  const loadSaved = useCallback(async () => {
    setSavedLoading(true);
    setError("");
    try {
      setSaved((await apiJson<{ data: SavedItem[] }>("/api/intelligence/comparisons")).data);
    } catch (e) {
      fail(e);
    } finally {
      setSavedLoading(false);
    }
  }, [fail]);

  useEffect(() => {
    if (tab === "saved" && saved === null) void loadSaved();
  }, [tab, saved, loadSaved]);

  const openSaved = async (id: string) => {
    setError("");
    try {
      const res = await apiJson<{ comparison: ComparisonResult }>(`/api/intelligence/comparisons/${encodeURIComponent(id)}`);
      setComparison(res.comparison);
    } catch (e) {
      fail(e);
    }
  };

  const deleteSaved = async (id: string) => {
    if (!confirm("Delete this saved comparison?")) return;
    setError("");
    try {
      await apiJson<{ success: boolean }>(`/api/intelligence/comparisons/${encodeURIComponent(id)}`, { method: "DELETE" });
      setSaved((prev) => (prev ?? []).filter((s) => s.id !== id));
      setStatus("Comparison deleted.");
    } catch (e) {
      fail(e);
    }
  };

  const toggleCompare = (id: string) =>
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 6 ? prev : [...prev, id]));

  const needStartup = (
    <Empty>
      No startup selected. Use the Search tab and choose <strong>Details</strong> on a result.
    </Empty>
  );

  const tabBody = () => {
    switch (tab) {
      case "search":
        return (
          <div className="space-y-5">
            <form role="search" onSubmit={(e) => e.preventDefault()} className="p-4 rounded-xl border border-border bg-card space-y-4">
              <div className="relative">
                <label htmlFor="intel-q" className="block text-xs font-semibold mb-1">Search startups</label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="intel-q" type="text" value={q} maxLength={200} autoComplete="off"
                    onChange={(e) => { setQ(e.target.value); setPage(1); }}
                    placeholder="Name, keyword or description" className={`${field} pl-9 pr-9`}
                    aria-controls="intel-suggestions"
                  />
                  {q && (
                    <button type="button" aria-label="Clear search" onClick={() => { setQ(""); setPage(1); setSuggestions([]); }}
                      className="absolute right-2 top-2 p-0.5 text-muted-foreground hover:text-foreground">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {suggestions.length > 0 && (
                  <ul id="intel-suggestions" aria-label="Name suggestions" className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-card shadow-lg max-h-56 overflow-y-auto">
                    {suggestions.map((s) => (
                      <li key={s}>
                        <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-secondary"
                          onClick={() => { setQ(s); setPage(1); setSuggestions([]); }}>
                          {s}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label htmlFor="f-industry" className="block text-xs font-semibold mb-1">Industry</label>
                  <select id="f-industry" className={field} value={industry} onChange={(e) => { setIndustry(e.target.value); setPage(1); }}>
                    <option value="">All</option>
                    {INDUSTRIES.filter((i) => i !== "UNKNOWN").map((i) => <option key={i} value={i}>{label(i)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="f-outcome" className="block text-xs font-semibold mb-1">Outcome</label>
                  <select id="f-outcome" className={field} value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }}>
                    <option value="">All</option>
                    {OUTCOMES.map((i) => <option key={i} value={i}>{label(i) === UNAVAILABLE ? "Unknown" : label(i)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="f-stage" className="block text-xs font-semibold mb-1">Funding stage</label>
                  <select id="f-stage" className={field} value={fundingStage} onChange={(e) => { setFundingStage(e.target.value); setPage(1); }}>
                    <option value="">All</option>
                    {FUNDING_STAGES.filter((i) => i !== "UNKNOWN").map((i) => <option key={i} value={i}>{label(i)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="f-model" className="block text-xs font-semibold mb-1">Business model</label>
                  <select id="f-model" className={field} value={businessModel} onChange={(e) => { setBusinessModel(e.target.value); setPage(1); }}>
                    <option value="">All</option>
                    {BUSINESS_MODEL_TYPES.filter((i) => i !== "UNKNOWN").map((i) => <option key={i} value={i}>{label(i)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="f-country" className="block text-xs font-semibold mb-1">Country</label>
                  <input id="f-country" className={field} value={country} maxLength={100} onChange={(e) => { setCountry(e.target.value); setPage(1); }} />
                </div>
                <div>
                  <label htmlFor="f-sort" className="block text-xs font-semibold mb-1">Sort</label>
                  <select id="f-sort" className={field} value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
                    {SORTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                  </select>
                </div>
              </div>
              <button type="button" onClick={resetFilters} className={`${btn} inline-flex items-center gap-1.5`}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reset filters
              </button>
            </form>

            {compareIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-border bg-card">
                <span className="text-sm">{compareIds.length} selected for comparison (2 to 6).</span>
                <button className={`${btnPrimary} inline-flex items-center gap-1.5`} disabled={compareIds.length < 2 || comparing} onClick={() => runCompare(false)}>
                  <Scale className="h-4 w-4" aria-hidden="true" /> Compare
                </button>
                <button className={btn} disabled={compareIds.length < 2 || comparing} onClick={() => runCompare(true)}>Compare and save</button>
                <button className={btn} onClick={() => setCompareIds([])}>Clear selection</button>
              </div>
            )}

            {comparison && <ComparisonTable comparison={comparison} onClose={() => setComparison(null)} />}

            {searching && !results ? <Skeleton /> : results && results.data.length === 0 ? (
              <Empty>No startups matched. Try fewer filters or a different keyword.</Empty>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy={searching}>
                {results?.data.map((s) => (
                  <StartupCard key={s.id} s={s} selected={s.id === selectedId} comparing={compareIds.includes(s.id)}
                    onDetails={() => selectStartup(s.id, "models")} onToggleCompare={() => toggleCompare(s.id)}
                    onCompetitors={() => { void selectStartup(s.id, "competitors"); }} />
                ))}
              </div>
            )}

            {results && results.totalPages > 1 && (
              <nav aria-label="Pagination" className="flex items-center justify-center gap-3">
                <button className={`${btn} inline-flex items-center gap-1`} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
                </button>
                <span className="text-sm">Page {results.page} of {results.totalPages}</span>
                <button className={`${btn} inline-flex items-center gap-1`} disabled={page >= results.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </nav>
            )}
            {results?.truncated && (
              <p className="text-xs text-muted-foreground">Very broad query: the total may be an undercount. Add a keyword or filter.</p>
            )}
          </div>
        );

      case "similar":
        return (
          <div className="space-y-5">
            <form onSubmit={runMatch} className="p-4 rounded-xl border border-border bg-card space-y-3">
              <div>
                <label htmlFor="idea-name" className="block text-xs font-semibold mb-1">Idea name</label>
                <input id="idea-name" className={field} value={ideaName} maxLength={200} required onChange={(e) => setIdeaName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="idea-desc" className="block text-xs font-semibold mb-1">Describe the problem and the product (10 to 5000 characters)</label>
                <textarea id="idea-desc" className={`${field} min-h-32`} value={ideaText} maxLength={5000} minLength={10} required onChange={(e) => setIdeaText(e.target.value)} />
              </div>
              <button type="submit" className={btnPrimary} disabled={matching}>{matching ? "Matching..." : "Find similar startups"}</button>
            </form>
            {matching && <Skeleton />}
            {match && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  {match.disclaimer} Algorithm {match.algorithmVersion}. {match.semantic.used ? "Semantic scoring used." : `Lexical scoring only (${match.semantic.reason}).`}
                  {" "}Weights are not scientifically validated.
                </p>
                {match.results.length === 0 ? <Empty>No similar startups were found in the database.</Empty> : match.results.map((r, i) => (
                  <div key={r.startupId ?? i} className="p-4 rounded-xl border border-border bg-card space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{show(r.name)}</span>
                      <span className="flex gap-2">
                        <Badge>Score {Math.round(r.score * 100)}%</Badge>
                        <Badge>Confidence {r.confidence}</Badge>
                        <Badge>Coverage {Math.round(r.coverage * 100)}%</Badge>
                        <Badge>{label(r.verificationStatus)}</Badge>
                      </span>
                    </div>
                    <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
                      {r.explanation.map((x, j) => <li key={j}>{x}</li>)}
                    </ul>
                    {r.missingDimensions.length > 0 && (
                      <p className="text-xs text-muted-foreground">Not compared (data unavailable): {r.missingDimensions.join(", ")}.</p>
                    )}
                    {r.startupId && <button className={btn} onClick={() => selectStartup(r.startupId as string, "models")}>Details</button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case "competitors":
        return !selectedId ? needStartup : (
          <div className="space-y-4">
            <p className="text-sm">Selected: <strong>{detail ? detail.startup.name : "loading"}</strong></p>
            <button className={btnPrimary} onClick={loadCompetitors} disabled={competitorsLoading}>Find related startups</button>
            {competitorsLoading && <Skeleton rows={2} />}
            {competitors && (competitors.length === 0 ? <Empty>No related startups met the rules. Same industry alone is not enough.</Empty> : (
              <ul className="space-y-3">
                {competitors.map((c, i) => (
                  <li key={c.id ?? i} className="p-4 rounded-xl border border-border bg-card space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{show(c.name)}</span>
                      <Badge>{c.relationship.type}</Badge>
                      <Badge>{c.relationship.basis}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{c.relationship.reason}</p>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        );

      case "models":
        return !selectedId ? needStartup : detailLoading || !detail ? <Skeleton rows={2} /> : (
          <div className="space-y-4">
            <StartupFacts s={detail.startup} />
            <section className="p-4 rounded-xl border border-border bg-card space-y-2" aria-labelledby="bm-h">
              <h2 id="bm-h" className="font-bold text-sm uppercase tracking-wider">Business model</h2>
              {detail.businessModel ? (
                <>
                  <p className="text-sm">
                    {detail.businessModel.types.map(label).join(", ")} <Badge>{detail.businessModel.basis === "STORED" ? "Curated" : "Rule based guess"}</Badge>{" "}
                    <Badge>Confidence {detail.businessModel.confidence}</Badge>
                  </p>
                  {detail.businessModel.matchedSignals.length > 0 && (
                    <p className="text-xs text-muted-foreground">Signals: {detail.businessModel.matchedSignals.join(", ")}</p>
                  )}
                </>
              ) : <p className="text-sm text-muted-foreground">{UNAVAILABLE}</p>}
              <p className="text-xs text-muted-foreground">A business model label is a description. It is not a cause of success or failure.</p>
            </section>
            {detail.failureReasons.length > 0 && (
              <section className="p-4 rounded-xl border border-border bg-card space-y-2" aria-labelledby="fr-h">
                <h2 id="fr-h" className="font-bold text-sm uppercase tracking-wider">Recorded failure reasons</h2>
                <ul className="space-y-2">
                  {detail.failureReasons.map((r) => (
                    <li key={r.id} className="text-sm"><Badge>{r.category}</Badge> <span className="text-muted-foreground">{r.description}</span></li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Reasons come from the seed or curated data and may be unsourced. Check the Evidence tab.</p>
              </section>
            )}
          </div>
        );

      case "outcomes":
        return !selectedId ? needStartup : detailLoading || !detail ? <Skeleton rows={2} /> : (
          <div className="space-y-4">
            <StartupFacts s={detail.startup} />
            {detail.outcome ? (
              <section className="p-4 rounded-xl border border-border bg-card space-y-3" aria-labelledby="oc-h">
                <h2 id="oc-h" className="font-bold text-sm uppercase tracking-wider">Outcome</h2>
                <p className="text-sm">
                  {label(detail.outcome.classification.outcome)} <Badge>{detail.outcome.classification.scope}</Badge>{" "}
                  {detail.outcome.classification.unsourced && <Badge>Unsourced</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">{detail.outcome.classification.reason}</p>
                {detail.outcome.timeline.length === 0 ? <p className="text-sm text-muted-foreground">No dated events are recorded.</p> : (
                  <ol className="space-y-2 border-l border-border pl-4">
                    {detail.outcome.timeline.map((t, i) => (
                      <li key={i} className="text-sm">
                        <strong>{t.date ? t.date.slice(0, t.datePrecision === "YEAR" ? 4 : t.datePrecision === "MONTH" ? 7 : 10) : "Date unavailable"}</strong>{" "}
                        {label(t.type)} {t.title ? `: ${t.title}` : ""} <Badge>{t.outcomeScope}</Badge> {t.sourceId ? <Badge>Sourced</Badge> : <Badge>No source</Badge>}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            ) : <p className="text-sm text-muted-foreground">{UNAVAILABLE}</p>}
          </div>
        );

      case "evidence":
        return !selectedId ? needStartup : detailLoading || !detail ? <Skeleton rows={2} /> : (
          <div className="space-y-4">
            <StartupFacts s={detail.startup} />
            {detail.evidence ? (
              <section className="p-4 rounded-xl border border-border bg-card space-y-3" aria-labelledby="ev-h">
                <h2 id="ev-h" className="font-bold text-sm uppercase tracking-wider">Sources and completeness</h2>
                <p className="text-sm">Completeness {Math.round(detail.evidence.completeness.score * 100)}%. Missing: {detail.evidence.completeness.missing.length ? detail.evidence.completeness.missing.join(", ") : "none"}.</p>
                {detail.evidence.note && <p className="text-sm text-muted-foreground">{detail.evidence.note}</p>}
                <ul className="space-y-2">
                  {detail.evidence.sources.map((src) => {
                    const href = safeHttpsHref(src.url);
                    return (
                      <li key={src.id} className="text-sm">
                        {href ? <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">{src.title ?? src.url}</a> : <span>{src.title ?? src.url}</span>}{" "}
                        <Badge>{label(src.sourceType)}</Badge> <Badge>{label(src.verificationStatus)}</Badge> <span className="text-xs text-muted-foreground">{show(src.publisher)}</span>
                      </li>
                    );
                  })}
                </ul>
                {detail.evidence.claimGroups.some((g) => g.conflicting) && (
                  <div className="text-sm">
                    <strong>Conflicting claims (all retained):</strong>
                    <ul className="list-disc pl-5">
                      {detail.evidence.claimGroups.filter((g) => g.conflicting).map((g) => <li key={g.claimKey}>{g.claimKey}: {g.distinctValues.join(" / ")}</li>)}
                    </ul>
                  </div>
                )}
              </section>
            ) : <p className="text-sm text-muted-foreground">{UNAVAILABLE}</p>}
          </div>
        );

      case "saved":
        return (
          <div className="space-y-4">
            {savedLoading && <Skeleton rows={2} />}
            {saved && (saved.length === 0 ? <Empty>No saved comparisons yet. Select 2 to 6 startups in Search and choose Compare and save.</Empty> : (
              <ul className="space-y-3">
                {saved.map((s) => (
                  <li key={s.id} className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-sm">{s.title ?? "Untitled comparison"}</p>
                      <p className="text-xs text-muted-foreground">{s.startupIds.length} startups, saved {new Date(s.createdAt).toLocaleDateString()}</p>
                    </div>
                    <div className="flex gap-2">
                      <button className={btn} onClick={() => openSaved(s.id)}>Open</button>
                      <a className={`${btn} inline-flex items-center gap-1`} href={`/api/intelligence/export?comparisonId=${encodeURIComponent(s.id)}&format=csv`}>
                        <Download className="h-4 w-4" aria-hidden="true" /> CSV
                      </a>
                      <button className={`${btn} inline-flex items-center gap-1`} aria-label={`Delete comparison ${s.title ?? s.id}`} onClick={() => deleteSaved(s.id)}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ))}
            {comparison && <ComparisonTable comparison={comparison} onClose={() => setComparison(null)} />}
            <p className="text-xs text-muted-foreground">PDF export is not available. CSV only.</p>
          </div>
        );
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Startup Intelligence</h1>
        <p className="text-muted-foreground mt-1.5">
          Search stored startups, compare them, and see which are similar to an idea. Similarity compares text. It does not predict success or failure.
        </p>
      </div>

      <div role="tablist" aria-label="Intelligence sections" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="intel-panel"
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 rounded-lg text-sm font-semibold border focus:outline-none focus:ring-2 focus:ring-primary ${tab === t.id ? "bg-primary text-primary-foreground border-primary" : "border-border bg-card hover:bg-secondary"}`}>
            {t.name}
          </button>
        ))}
      </div>

      <div aria-live="polite" role="status" className="text-xs text-muted-foreground min-h-4">{status}</div>
      {error && <div role="alert" className="p-3 rounded-lg border border-destructive/30 bg-destructive/5 text-sm">{error}</div>}

      <div id="intel-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>{tabBody()}</div>
    </div>
  );
}

function StartupCard(props: {
  s: StartupView; selected: boolean; comparing: boolean;
  onDetails: () => void; onToggleCompare: () => void; onCompetitors: () => void;
}) {
  const { s } = props;
  return (
    <div className={`rounded-xl border bg-card/60 p-4 space-y-3 ${props.selected ? "border-primary" : "border-border"}`}>
      <div className="flex justify-between items-start gap-2">
        <h3 className="font-extrabold text-base">{s.name}</h3>
        <Badge>{label(s.outcome) === UNAVAILABLE ? "Outcome unknown" : label(s.outcome)}</Badge>
      </div>
      <p className="text-[11px] uppercase font-bold text-muted-foreground tracking-wider">
        {show(s.industry)} / {show(s.businessModel)}
      </p>
      <p className="text-xs text-muted-foreground line-clamp-3">{s.description}</p>
      <p className="text-[11px] text-muted-foreground">
        Funding {money(s.fundingRaised)} | Founded {show(s.foundedYear)} | Closed {show(s.closedYear)} | {label(s.verificationStatus)} | {s.sourceCount} source{s.sourceCount === 1 ? "" : "s"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} onClick={props.onDetails}>Details</button>
        <button className={btn} onClick={props.onCompetitors}>Related</button>
        <label className="inline-flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={props.comparing} onChange={props.onToggleCompare} />
          Compare
        </label>
      </div>
    </div>
  );
}

function StartupFacts({ s }: { s: StartupView }) {
  return (
    <section className="p-4 rounded-xl border border-border bg-card space-y-2" aria-label="Startup summary">
      <h2 className="text-2xl font-extrabold">{s.name}</h2>
      <p className="text-sm text-muted-foreground">{s.description}</p>
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        {([
          ["Industry", show(s.industry)], ["Business model", show(s.businessModel)], ["Revenue model", show(s.revenueModel)],
          ["Target audience", show(s.targetAudience)], ["Country", show(s.country)], ["Funding stage", label(s.fundingStage)],
          ["Funding raised", money(s.fundingRaised)], ["Founded", show(s.foundedYear)], ["Closed", show(s.closedYear)],
          ["Website (unverified)", show(s.website)], ["Verification", label(s.verificationStatus)], ["Legacy status", show(s.status)],
        ] as const).map(([k, v]) => (
          <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold">{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function ComparisonTable({ comparison, onClose }: { comparison: ComparisonResult; onClose: () => void }) {
  return (
    <section className="p-4 rounded-xl border border-border bg-card space-y-3 overflow-x-auto" aria-label="Comparison">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-sm uppercase tracking-wider">Comparison</h2>
        <button className={btn} onClick={onClose}>Close</button>
      </div>
      {comparison.missingStartupIds.length > 0 && (
        <p className="text-xs text-muted-foreground">{comparison.missingStartupIds.length} selected startup(s) no longer exist and were left out.</p>
      )}
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr>
            <th scope="col" className="text-left p-2 border-b border-border">Field</th>
            {comparison.startups.map((s) => <th scope="col" key={s.id} className="text-left p-2 border-b border-border">{s.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {comparison.rows.map((r) => (
            <tr key={r.field}>
              <th scope="row" className="text-left p-2 border-b border-border font-semibold">{label(r.field.replace(/([A-Z])/g, "_$1"))}</th>
              {r.values.map((v, i) => <td key={i} className="p-2 border-b border-border">{show(v)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
