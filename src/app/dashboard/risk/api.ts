/**
 * Client side types and helpers for the risk dashboard. UNCOMPILED and not browser tested.
 * Only pure modules without node imports are imported at runtime (types.ts, chart-geometry.ts).
 * All text from the API is rendered as React text, never as HTML.
 */
import { apiJson } from "../intelligence/api";
import type { EvidenceRef, Indicator, Mitigation, Origin, RiskBand, RiskDimension } from "@/lib/risk/types";

export { apiJson, errorText, ApiFailure, safeHttpsHref, show, label } from "../intelligence/api";

export interface DimensionView {
  dimension: RiskDimension;
  score: number | null;
  status: "SCORED" | "INSUFFICIENT_DATA";
  effectiveScore: number;
  known: boolean;
  category: RiskBand | null;
  confidence: number;
  dataCompleteness: number;
  indicators: Indicator[];
  evidence: EvidenceRef[];
  warnings: string[];
  mitigation: Mitigation[];
  missingInputs: string[];
}

export interface ResultView {
  algorithmVersion: string;
  configVersion: string;
  overallScore: number;
  band: RiskBand;
  confidence: number;
  completeness: number;
  dimensions: DimensionView[];
  unknownDimensions: RiskDimension[];
  disclaimer: string;
}

export interface HistoryView {
  comparableCount: number;
  failedCount: number;
  topFailedSimilarity: number | null;
  patterns: Array<{ kind: string; summary: string; startupIds: string[]; evidence: EvidenceRef[] }>;
  differences: Array<{ startupId: string; note: string }>;
  limitations: string[];
  conflicts: string[];
  empty: boolean;
}

export interface RoadmapView extends Mitigation {
  phase: "NOW" | "NEXT" | "LATER";
  impact: number;
}

export interface AssessmentView {
  id: string;
  startupId: string | null;
  ideaName: string;
  createdAt: string;
  result: ResultView;
  history: HistoryView | null;
  roadmap?: RoadmapView[];
  disclaimer: string;
}

export interface SummaryView {
  id: string;
  ideaName: string;
  overallScore: number;
  band: RiskBand;
  confidence: number;
  completeness: number;
  createdAt: string;
}

export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type SignalStatusView = "NEW" | "ACKNOWLEDGED" | "INVESTIGATING" | "RESOLVED" | "DISMISSED";

export interface SignalView {
  id: string;
  assessmentId: string;
  dimension: RiskDimension;
  code: string;
  severity: Severity;
  origin: Origin;
  title: string;
  status: SignalStatusView;
  evidence: EvidenceRef[];
  detectedAt: string;
}

/** Mirrors SIGNAL_TRANSITIONS on the server, which remains the authority. */
export const NEXT_STATUSES: Record<SignalStatusView, readonly SignalStatusView[]> = {
  NEW: ["ACKNOWLEDGED", "INVESTIGATING", "DISMISSED"],
  ACKNOWLEDGED: ["INVESTIGATING", "RESOLVED", "DISMISSED"],
  INVESTIGATING: ["RESOLVED", "DISMISSED"],
  RESOLVED: [],
  DISMISSED: [],
};

export interface TrendView {
  points: Array<{ assessmentId: string; createdAt: string; overallScore: number; band: RiskBand; confidence: number; delta: number | null; comparable: boolean }>;
  direction: "NO_DATA" | "SINGLE" | "UP" | "DOWN" | "FLAT";
  note: string;
}

export type ScenarioResultView =
  | { hypothetical: true; refused: false; kind: string; amount: number; assumptions: string[]; baseline: { overallScore: number; band: RiskBand }; scenario: ResultView; delta: number }
  | { hypothetical: true; refused: true; kind: string; amount: number; assumptions: string[]; reason: string; missingInputs: string[] };

export interface ScenarioView {
  id: string;
  assessmentId: string;
  spec: { kind: string; amount: number };
  result: ScenarioResultView;
  createdAt: string;
}

export interface StatementView {
  text: string;
  label: "GENERATED" | "HISTORICAL_FACT";
  evidenceIds: string[];
}

export interface ExplanationView {
  assessmentId: string;
  question: { id: string; text: string };
  mode: "TEMPLATE" | "LLM";
  fallbackReason: string | null;
  engine: { overallScore: number; band: string; confidence: number; completeness: number };
  statements: StatementView[];
  evidence: Array<{ id: string; text: string; kind: string; sourceUrl?: string | null }>;
  droppedClaims: number;
  labels: { GENERATED: string; HISTORICAL_FACT: string };
  disclaimer: string;
}

export const QUESTIONS: ReadonlyArray<{ id: string; text: string }> = [
  { id: "WHY_SCORE", text: "Why did this idea receive this risk score?" },
  { id: "TOP_RISKS", text: "What are the biggest risks?" },
  { id: "EVIDENCE", text: "What evidence supports the main risks?" },
  { id: "REDUCE_RISK", text: "What would reduce the risk the most?" },
  { id: "MISSING_DATA", text: "What is unknown or missing, and what would resolve it?" },
  { id: "SIMILAR_FAILURES", text: "Which similar startups shut down, and what do stored sources say about why?" },
  { id: "CONFIDENCE", text: "How confident is this assessment?" },
  { id: "FIRST_STEPS", text: "What should be done first?" },
  { id: "FREE_TEXT", text: "Ask my own question (bounded to 500 characters)" },
];

export const SCENARIO_OPTIONS: ReadonlyArray<{ kind: string; label: string; unit: string }> = [
  { kind: "FUNDING_CUT", label: "Funding cut", unit: "percent" },
  { kind: "CAC_INCREASE", label: "Customer acquisition cost increase", unit: "percent" },
  { kind: "RETENTION_DROP", label: "Retention drop", unit: "points" },
  { kind: "COMPETITOR_ENTRY", label: "New competitors enter", unit: "competitors" },
  { kind: "LAUNCH_DELAY", label: "Launch delay", unit: "months" },
  { kind: "NEW_COUNTRY", label: "Expansion to new countries", unit: "countries" },
  { kind: "PRICE_CUT", label: "Price cut", unit: "percent" },
];

export const api = {
  list: (signal?: AbortSignal) => apiJson<{ data: SummaryView[] }>("/api/risk-assessments?pageSize=20", { signal }),
  get: (id: string, signal?: AbortSignal) => apiJson<AssessmentView>(`/api/risk-assessments/${encodeURIComponent(id)}`, { signal }),
  create: (input: unknown) => apiJson<{ assessment: AssessmentView; signals: SignalView[] }>("/api/risk-assessments", { method: "POST", body: JSON.stringify({ input }) }),
  signals: (id: string, signal?: AbortSignal) => apiJson<{ data: SignalView[] }>(`/api/risk-assessments/${encodeURIComponent(id)}/signals`, { signal }),
  trend: (id: string, signal?: AbortSignal) => apiJson<TrendView>(`/api/risk-assessments/${encodeURIComponent(id)}/history`, { signal }),
  scenarios: (id: string, signal?: AbortSignal) => apiJson<{ data: ScenarioView[] }>(`/api/risk-assessments/${encodeURIComponent(id)}/scenarios`, { signal }),
  runScenario: (id: string, spec: { kind: string; amount: number }) =>
    apiJson<ScenarioView>(`/api/risk-assessments/${encodeURIComponent(id)}/scenarios`, { method: "POST", body: JSON.stringify(spec) }),
  explain: (id: string, question: string, text?: string) =>
    apiJson<ExplanationView>(`/api/risk-assessments/${encodeURIComponent(id)}/explain`, { method: "POST", body: JSON.stringify(text ? { question, text } : { question }) }),
  setSignalStatus: (signalId: string, status: string) =>
    apiJson<SignalView>(`/api/risk-signals/${encodeURIComponent(signalId)}`, { method: "PATCH", body: JSON.stringify({ status }) }),
};

/** Fetches the PDF and saves it with a fixed file name. Nothing from the API names the file. */
export async function downloadReport(id: string): Promise<void> {
  const res = await fetch(`/api/risk-assessments/${encodeURIComponent(id)}/report`, { method: "POST", credentials: "same-origin" });
  if (!res.ok) throw new Error(res.status === 429 ? "Too many requests. Please wait a moment and try again." : "The report could not be created.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "risk-report.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const BAND_COLORS: Record<RiskBand, { bg: string; text: string }> = {
  // White text on each background is at least 4.5:1 (WCAG AA).
  VERY_LOW: { bg: "#15803d", text: "#ffffff" },
  LOW: { bg: "#4d7c0f", text: "#ffffff" },
  MODERATE: { bg: "#b45309", text: "#ffffff" },
  HIGH: { bg: "#c2410c", text: "#ffffff" },
  CRITICAL: { bg: "#b91c1c", text: "#ffffff" },
};

export const pct = (n: number) => `${Math.round(n * 100)}%`;
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Unavailable" : d.toISOString().slice(0, 10);
};
