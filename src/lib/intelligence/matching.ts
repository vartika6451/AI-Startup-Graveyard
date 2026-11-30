/**
 * Hybrid, explainable startup matching. Pure functions, no I/O.
 *
 * Score semantics (all documented here because they are easy to misread):
 * - Each of the 8 dimensions gets a score in [0,1], or null when either side has no data.
 * - `total` is the weighted mean over AVAILABLE dimensions with weights renormalised. It
 *   answers "how alike are the things we could compare".
 * - `coverage` is the share of the total weight that was available (0..1).
 * - `score` = total * coverage. It equals the weighted sum with missing dimensions counted as
 *   zero, so a missing dimension can never raise it. Ranking and thresholds use `score`.
 * - `confidence` comes from coverage and from evidence (sources, verification). It is NOT a
 *   probability and similarity does not predict failure (see DISCLAIMER).
 *
 * Weights come only from server code or server config (DEFAULT_WEIGHTS, resolveWeights).
 * No function here reads weights from a query or candidate object.
 */
import { cosineSimilarity } from "./embedding.ts";
import { cleanText, tokenSet } from "./normalize.ts";
import { classifyBusinessModel } from "./business-model.ts";
import { mapIndustries } from "./taxonomy.ts";
import type { VerificationStatus } from "./taxonomy.ts";

export const MATCHING_ALGORITHM_VERSION = "v1";

export const DIMENSIONS = [
  "problem", "solution", "customerSegment", "industry", "businessModel", "revenueModel", "technology", "geography",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export type Weights = Record<Dimension, number>;

export const DEFAULT_WEIGHTS: Readonly<Weights> = Object.freeze({
  problem: 0.2, solution: 0.2, customerSegment: 0.15, industry: 0.1,
  businessModel: 0.15, revenueModel: 0.1, technology: 0.05, geography: 0.05,
});

export const DISCLAIMER =
  "Similarity compares descriptions only. It does not predict whether any startup will succeed or fail, and it does not explain why another company failed.";

const WEIGHT_TOLERANCE = 1e-6;

export function validateWeights(w: unknown): { ok: true; weights: Weights } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (typeof w !== "object" || w === null || Array.isArray(w)) return { ok: false, issues: ["weights must be an object"] };
  const src = w as Record<string, unknown>;
  const out = {} as Weights;
  let sum = 0;
  for (const d of DIMENSIONS) {
    const v = Object.prototype.hasOwnProperty.call(src, d) ? src[d] : undefined;
    if (typeof v !== "number" || !Number.isFinite(v)) issues.push(`${d} must be a finite number`);
    else if (v < 0) issues.push(`${d} must not be negative`);
    else {
      out[d] = v;
      sum += v;
    }
  }
  for (const k of Object.keys(src)) {
    if (!(DIMENSIONS as readonly string[]).includes(k)) issues.push(`unknown dimension ${k.slice(0, 40)}`);
  }
  if (issues.length === 0 && Math.abs(sum - 1) > WEIGHT_TOLERANCE) issues.push(`weights must sum to 1 (got ${sum})`);
  return issues.length === 0 ? { ok: true, weights: out } : { ok: false, issues };
}

/** Server-side config only. `override` may be a parsed MATCHING_WEIGHTS_JSON, never request data. Throws when invalid. */
export function resolveWeights(override?: unknown): Weights {
  if (override === undefined) return { ...DEFAULT_WEIGHTS };
  const res = validateWeights(override);
  if (!res.ok) throw new Error(`invalid matching weights: ${res.issues.join("; ")}`);
  return res.weights;
}

export function weightsFromEnv(raw: string | undefined): Weights {
  if (raw === undefined || raw.trim() === "") return { ...DEFAULT_WEIGHTS };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("invalid matching weights: MATCHING_WEIGHTS_JSON is not valid JSON");
  }
  return resolveWeights(parsed);
}

export interface SourceRef {
  id: string;
  url: string;
}

export interface StartupProfile {
  id?: string;
  name?: string | null;
  problem?: string | null;
  solution?: string | null;
  customerSegment?: string | null;
  industry?: string | null;
  businessModel?: string | null;
  revenueModel?: string | null;
  technology?: string | null;
  geography?: string | null;
  /** Optional whole-profile vector. Used only when both sides have one of equal length. */
  embedding?: number[] | null;
  verificationStatus?: VerificationStatus;
  sources?: SourceRef[];
}

export interface DimensionScore {
  /** null means unavailable (a side had no data). It is never treated as a match. */
  score: number | null;
  weight: number;
  lexical: number | null;
  semantic: number | null;
  evidence: { matched: string[]; queryValue: string | null; candidateValue: string | null };
}

export type Confidence = "low" | "medium" | "high";

export interface MatchResult {
  algorithmVersion: string;
  startupId: string | null;
  name: string | null;
  weights: Weights;
  dimensions: Record<Dimension, DimensionScore>;
  total: number;
  coverage: number;
  score: number;
  confidence: Confidence;
  semantic: { used: boolean; reason: string };
  explanation: string[];
  missingDimensions: Dimension[];
  sources: SourceRef[];
  verificationStatus: VerificationStatus;
  disclaimer: string;
}

const MAX_EVIDENCE_TERMS = 8;
const MAX_VALUE_CHARS = 120;

function present(v: string | null | undefined): v is string {
  return typeof v === "string" && cleanText(v) !== "";
}

function clip(v: string): string {
  const c = cleanText(v, MAX_VALUE_CHARS);
  return c;
}

function jaccard(a: Set<string>, b: Set<string>): { score: number; shared: string[] } {
  if (a.size === 0 || b.size === 0) return { score: 0, shared: [] };
  const shared: string[] = [];
  for (const t of a) if (b.has(t)) shared.push(t);
  const union = a.size + b.size - shared.length;
  return { score: shared.length / union, shared: shared.sort() };
}

function setJaccard(a: readonly string[], b: readonly string[]): { score: number; shared: string[] } {
  return jaccard(new Set(a), new Set(b));
}

function emptyDim(weight: number): DimensionScore {
  return { score: null, weight, lexical: null, semantic: null, evidence: { matched: [], queryValue: null, candidateValue: null } };
}

function semanticValue(q: StartupProfile, c: StartupProfile): number | null {
  const a = q.embedding;
  const b = c.embedding;
  if (!a || !b || a.length === 0 || a.length !== b.length) return null;
  return Math.max(0, cosineSimilarity(a, b));
}

function scoreDimension(dim: Dimension, q: StartupProfile, c: StartupProfile, weight: number, sem: number | null): DimensionScore {
  const qv = q[dim];
  const cv = c[dim];
  if (!present(qv) || !present(cv)) return emptyDim(weight);
  const base: DimensionScore = emptyDim(weight);
  base.evidence.queryValue = clip(qv);
  base.evidence.candidateValue = clip(cv);

  if (dim === "industry") {
    const r = setJaccard(mapIndustries(qv), mapIndustries(cv));
    // OTHER and UNKNOWN carry no information, so sharing them is not a match.
    const shared = r.shared.filter((s) => s !== "OTHER" && s !== "UNKNOWN");
    const a = mapIndustries(qv).filter((s) => s !== "OTHER" && s !== "UNKNOWN");
    const b = mapIndustries(cv).filter((s) => s !== "OTHER" && s !== "UNKNOWN");
    const score = a.length === 0 || b.length === 0 ? (cleanText(qv) === cleanText(cv) ? 1 : 0) : setJaccard(a, b).score;
    base.score = score;
    base.lexical = score;
    base.evidence.matched = shared.length > 0 ? shared : score === 1 ? [cleanText(qv)] : [];
    return base;
  }
  if (dim === "businessModel") {
    const qt = classifyBusinessModel(qv).types.filter((t) => t !== "UNKNOWN");
    const ct = classifyBusinessModel(cv).types.filter((t) => t !== "UNKNOWN");
    if (qt.length === 0 || ct.length === 0) {
      const lex = jaccard(tokenSet(qv), tokenSet(cv));
      base.score = lex.score;
      base.lexical = lex.score;
      base.evidence.matched = lex.shared.slice(0, MAX_EVIDENCE_TERMS);
      return base;
    }
    const r = setJaccard(qt, ct);
    base.score = r.score;
    base.lexical = r.score;
    base.evidence.matched = r.shared;
    return base;
  }
  if (dim === "geography") {
    const same = cleanText(qv) === cleanText(cv);
    const lex = jaccard(tokenSet(qv), tokenSet(cv));
    const score = same ? 1 : lex.score;
    base.score = score;
    base.lexical = score;
    base.evidence.matched = same ? [cleanText(qv, MAX_VALUE_CHARS)] : lex.shared.slice(0, MAX_EVIDENCE_TERMS);
    return base;
  }
  // Free text dimensions.
  const lex = jaccard(tokenSet(qv), tokenSet(cv));
  base.lexical = lex.score;
  base.evidence.matched = lex.shared.slice(0, MAX_EVIDENCE_TERMS);
  if ((dim === "problem" || dim === "solution") && sem !== null) {
    base.semantic = sem;
    base.score = (lex.score + sem) / 2;
  } else {
    base.score = lex.score;
  }
  return base;
}

function describe(dim: Dimension, d: DimensionScore): string | null {
  if (d.score === null || d.score <= 0) return null;
  const label: Record<Dimension, string> = {
    problem: "problem description", solution: "solution description", customerSegment: "customer segment",
    industry: "industry", businessModel: "business model", revenueModel: "revenue model",
    technology: "technology", geography: "geography",
  };
  const pct = Math.round(d.score * 100);
  if (d.evidence.matched.length > 0) {
    return `Shared ${label[dim]} terms or values (${d.evidence.matched.join(", ")}); ${label[dim]} similarity ${pct}%.`;
  }
  return `${label[dim]} similarity ${pct}%, from semantic comparison only (no shared terms).`;
}

export function scoreCandidate(
  query: StartupProfile,
  candidate: StartupProfile,
  options: { weights?: Weights } = {},
): MatchResult {
  const weights = options.weights ? resolveWeights(options.weights) : { ...DEFAULT_WEIGHTS };
  const sem = semanticValue(query, candidate);
  const dimensions = {} as Record<Dimension, DimensionScore>;
  let weighted = 0;
  let available = 0;
  const missing: Dimension[] = [];
  for (const d of DIMENSIONS) {
    const ds = scoreDimension(d, query, candidate, weights[d], sem);
    dimensions[d] = ds;
    if (ds.score === null) {
      missing.push(d);
    } else {
      weighted += weights[d] * ds.score;
      available += weights[d];
    }
  }
  const total = available > 0 ? weighted / available : 0;
  const coverage = Math.min(1, available);
  const score = total * coverage;

  const sources = (candidate.sources ?? []).slice(0, 20);
  const verificationStatus: VerificationStatus = candidate.verificationStatus ?? "UNVERIFIED";
  let confidence: Confidence = "low";
  const hasEvidence = sources.length > 0 && (verificationStatus === "VERIFIED" || verificationStatus === "PARTIALLY_VERIFIED");
  if (coverage >= 0.7 && hasEvidence) confidence = "high";
  else if (coverage >= 0.4) confidence = "medium";
  if (verificationStatus === "DISPUTED" && confidence === "high") confidence = "medium";

  const semanticUsed = sem !== null && (dimensions.problem.semantic !== null || dimensions.solution.semantic !== null);
  const explanation: string[] = [];
  for (const d of DIMENSIONS) {
    const s = describe(d, dimensions[d]);
    if (s) explanation.push(s);
  }
  if (explanation.length === 0) explanation.push("No compared dimension had any overlap.");
  if (missing.length > 0) explanation.push(`Not compared because data was unavailable: ${missing.join(", ")}.`);
  explanation.push(`Compared ${Math.round(coverage * 100)}% of the weighting; confidence is ${confidence}.`);

  return {
    algorithmVersion: MATCHING_ALGORITHM_VERSION,
    startupId: candidate.id ?? null,
    name: candidate.name ?? null,
    weights,
    dimensions,
    total,
    coverage,
    score,
    confidence,
    semantic: semanticUsed
      ? { used: true, reason: "embedding similarity blended into problem and solution" }
      : { used: false, reason: "lexical only: no usable embeddings on both sides" },
    explanation,
    missingDimensions: missing,
    sources,
    verificationStatus,
    disclaimer: DISCLAIMER,
  };
}

export interface RankOptions {
  weights?: Weights;
  limit?: number;
  /** Results with score <= minScore are dropped. Default 0, so zero-overlap candidates are dropped. */
  minScore?: number;
}

/** Deterministic ranking: score desc, then id asc, then name asc. */
export function rankCandidates(query: StartupProfile, candidates: readonly StartupProfile[], opts: RankOptions = {}): MatchResult[] {
  const limit = Math.max(0, Math.min(opts.limit ?? 10, 100));
  const min = opts.minScore ?? 0;
  const results = candidates.map((c) => scoreCandidate(query, c, { weights: opts.weights })).filter((r) => r.score > min);
  results.sort((a, b) =>
    b.score - a.score ||
    (a.startupId ?? "").localeCompare(b.startupId ?? "") ||
    (a.name ?? "").localeCompare(b.name ?? ""));
  return results.slice(0, limit);
}
