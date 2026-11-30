/**
 * Historical pattern analysis over Feature 01 data via a narrow provider interface.
 * Rules: similarity is not causation. A pattern needs stored evidence. Unknown outcomes add
 * nothing in either direction. Conflicting or unsourced outcomes are excluded from counts and
 * listed as limitations. An empty history is "unknown", never "safe". No text claims that an
 * idea will fail.
 */
import type { Outcome } from "../intelligence/taxonomy.ts";
import type { Field } from "./input.ts";
import type { EvidenceRef } from "./types.ts";

export interface FailureReason {
  text: string;
  sourceId: string | null;
}

export interface HistoricalMatch {
  startupId: string;
  name: string;
  /** 0 to 1. Similarity, not risk. */
  similarity: number;
  outcome: Outcome;
  outcomeSourceIds: string[];
  /** True when stored sources disagree about the outcome. */
  conflictingOutcome?: boolean;
  industry?: string | null;
  businessModel?: string | null;
  failureReasons?: FailureReason[];
}

/** Narrow view over MatchingService, OutcomeService and EvidenceService. */
export interface RiskHistoryProvider {
  findSimilar(idea: { name: string; text: string }, opts: { limit: number; signal?: AbortSignal }): Promise<HistoricalMatch[]>;
}

export interface IdeaTraits {
  industry?: string | null;
  businessModel?: string | null;
}

export interface HistoricalPattern {
  kind: "SHUT_DOWN_REASON" | "SHUT_DOWN_CASE";
  summary: string;
  startupIds: string[];
  evidence: EvidenceRef[];
}

export interface HistoryAnalysis {
  comparableCount: number;
  failedCount: number;
  topFailedSimilarity: number | null;
  patterns: HistoricalPattern[];
  differences: Array<{ startupId: string; note: string }>;
  limitations: string[];
  conflicts: string[];
  /** True when the provider failed or returned nothing usable. */
  empty: boolean;
}

export async function analyzeHistory(
  provider: RiskHistoryProvider,
  idea: { name: string; text: string; traits?: IdeaTraits },
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<HistoryAnalysis> {
  const limits: string[] = ["Similarity between startups is not evidence that the same outcome will repeat."];
  let matches: HistoricalMatch[] = [];
  try {
    matches = await provider.findSimilar({ name: idea.name, text: idea.text }, { limit: opts.limit ?? 10, signal: opts.signal });
  } catch {
    limits.push("Historical lookup failed. History is unknown for this run.");
  }
  const out: HistoryAnalysis = {
    comparableCount: 0,
    failedCount: 0,
    topFailedSimilarity: null,
    patterns: [],
    differences: [],
    limitations: limits,
    conflicts: [],
    empty: matches.length === 0,
  };
  if (matches.length === 0) {
    limits.push("No comparable startups found. This is unknown, not safe.");
    return out;
  }
  const byReason = new Map<string, { text: string; ids: Set<string>; refs: EvidenceRef[] }>();
  for (const m of matches) {
    if (m.outcome === "UNKNOWN") {
      limits.push(`${m.name}: outcome unknown, excluded.`);
      continue;
    }
    if (m.conflictingOutcome) {
      out.conflicts.push(`${m.name}: stored sources disagree about the outcome. Excluded from counts.`);
      continue;
    }
    if (m.outcome === "SHUT_DOWN" && m.outcomeSourceIds.length === 0) {
      limits.push(`${m.name}: shutdown has no stored source. Excluded from counts.`);
      continue;
    }
    out.comparableCount += 1;
    addDifferences(out, m, idea.traits);
    if (m.outcome !== "SHUT_DOWN") continue;
    out.failedCount += 1;
    out.topFailedSimilarity = Math.max(out.topFailedSimilarity ?? 0, m.similarity);
    out.patterns.push({
      kind: "SHUT_DOWN_CASE",
      summary: `${m.name} shut down and has similarity ${m.similarity.toFixed(2)} to this idea.`,
      startupIds: [m.startupId],
      evidence: m.outcomeSourceIds.map((sourceId) => ({ note: `Shutdown source for ${m.name}`, startupId: m.startupId, sourceId })),
    });
    for (const r of m.failureReasons ?? []) {
      if (!r.sourceId) {
        limits.push(`${m.name}: a stated reason has no source and is not used as a pattern.`);
        continue;
      }
      const key = r.text.trim().toLowerCase();
      const g = byReason.get(key) ?? { text: r.text.trim(), ids: new Set<string>(), refs: [] };
      g.ids.add(m.startupId);
      g.refs.push({ note: r.text.trim(), startupId: m.startupId, sourceId: r.sourceId });
      byReason.set(key, g);
    }
  }
  for (const g of byReason.values()) {
    if (g.ids.size < 2) continue;
    out.patterns.push({
      kind: "SHUT_DOWN_REASON",
      summary: `Sourced reason "${g.text}" appears for ${g.ids.size} similar startups.`,
      startupIds: [...g.ids],
      evidence: g.refs,
    });
  }
  if (out.comparableCount < 3) limits.push("Fewer than 3 comparable startups with known outcomes. Patterns are weak.");
  if (out.comparableCount === 0) out.empty = true;
  return out;
}

function addDifferences(out: HistoryAnalysis, m: HistoricalMatch, t: IdeaTraits | undefined): void {
  if (!t) return;
  if (t.industry && m.industry && t.industry !== m.industry) out.differences.push({ startupId: m.startupId, note: `${m.name} is in ${m.industry}, this idea is in ${t.industry}.` });
  if (t.businessModel && m.businessModel && t.businessModel !== m.businessModel) {
    out.differences.push({ startupId: m.startupId, note: `${m.name} uses ${m.businessModel}, this idea uses ${t.businessModel}.` });
  }
}

/** Converts an analysis to the similarity input group. Zero comparables yields undefined (unknown). */
export function toSimilarityInput(a: HistoryAnalysis): { comparableCount: Field<number>; failedCount: Field<number>; topFailedSimilarity?: Field<number> } | undefined {
  if (a.comparableCount === 0) return undefined;
  return {
    comparableCount: { value: a.comparableCount, source: "HISTORICAL" },
    failedCount: { value: a.failedCount, source: "HISTORICAL" },
    ...(a.topFailedSimilarity !== null ? { topFailedSimilarity: { value: Math.min(1, Math.max(0, a.topFailedSimilarity)), source: "HISTORICAL" as const } } : {}),
  };
}
