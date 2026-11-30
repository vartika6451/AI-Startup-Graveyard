/**
 * Client side helpers for the intelligence dashboard. UNCOMPILED and not browser tested.
 * All text from the API is rendered as React text, never as HTML.
 */

export const UNAVAILABLE = "Unavailable";

export function show(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return UNAVAILABLE;
  if (typeof v === "string" && v.trim() === "") return UNAVAILABLE;
  return String(v);
}

export function label(v: string | null | undefined): string {
  if (!v || v === "UNKNOWN") return UNAVAILABLE;
  return v.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function money(millions: number | null | undefined): string {
  return typeof millions === "number" && Number.isFinite(millions) ? `$${millions}M` : UNAVAILABLE;
}

/** Only https URLs become links. Anything else is shown as plain text. */
export function safeHttpsHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export class ApiFailure extends Error {
  status: number;
  requestId: string | null;
  constructor(message: string, status: number, requestId: string | null) {
    super(message);
    this.status = status;
    this.requestId = requestId;
  }
}

export async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init.body ? { "Content-Type": "application/json", ...init.headers } : init.headers,
    credentials: "same-origin",
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = (body as { error?: { message?: string; requestId?: string } } | null)?.error;
    const message =
      res.status === 429 ? "Too many requests. Please wait a moment and try again." : err?.message ?? "Request failed.";
    throw new ApiFailure(message, res.status, err?.requestId ?? null);
  }
  return body as T;
}

export function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "";
  if (e instanceof ApiFailure) return e.requestId ? `${e.message} (reference ${e.requestId})` : e.message;
  return "Something went wrong. Please try again.";
}

export interface StartupView {
  id: string;
  name: string;
  description: string;
  industry: string | null;
  businessModel: string | null;
  businessModelType: string | null;
  revenueModel: string | null;
  targetAudience: string | null;
  country: string | null;
  fundingStage: string | null;
  fundingRaised: number | null;
  foundedYear: number | null;
  closedYear: number | null;
  website: string | null;
  status: string | null;
  outcome: string;
  verificationStatus: string;
  sourceCount: number;
  aliases: string[];
  relevance?: number;
}

export interface SearchResponse {
  data: StartupView[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  truncated: boolean;
}

export interface MatchItem {
  startupId: string | null;
  name: string | null;
  score: number;
  total: number;
  coverage: number;
  confidence: "low" | "medium" | "high";
  explanation: string[];
  missingDimensions: string[];
  verificationStatus: string;
  semantic: { used: boolean; reason: string };
  sources: Array<{ id: string; url: string }>;
}

export interface MatchResponse {
  algorithmVersion: string;
  results: MatchItem[];
  candidatesConsidered: number;
  semantic: { used: boolean; reason: string };
  disclaimer: string;
}

export interface CompetitorItem {
  id: string | null;
  name: string | null;
  relationship: { type: string; basis: "FACT" | "INFERRED"; reason: string };
}

export interface ComparisonResult {
  startups: Array<{ id: string; name: string }>;
  rows: Array<{ field: string; values: Array<string | number | null> }>;
  missingStartupIds: string[];
}

export interface SavedItem {
  id: string;
  title: string | null;
  startupIds: string[];
  createdAt: string;
}

export interface DetailResponse {
  startup: StartupView;
  failureReasons: Array<{ id: string; category: string; description: string }>;
  lessonsLearned: Array<{ id: string; lesson: string }>;
  businessModel: { types: string[]; primary: string; confidence: string; matchedSignals: string[]; basis: string } | null;
  outcome: {
    classification: { outcome: string; scope: string; basis: string; reason: string; unsourced: boolean };
    timeline: Array<{ type: string; date: string | null; datePrecision: string; title: string | null; outcomeScope: string; sourceId: string | null }>;
  } | null;
  evidence: {
    sources: Array<{ id: string; url: string; publisher: string | null; title: string | null; sourceType: string; verificationStatus: string; publishedAt: string | null }>;
    duplicateGroups: string[][];
    claimGroups: Array<{ claimKey: string; conflicting: boolean; distinctValues: string[]; claims: Array<{ claimKey: string; value: string; sourceId: string }> }>;
    completeness: { score: number; present: string[]; missing: string[] };
    note: string | null;
  } | null;
}
