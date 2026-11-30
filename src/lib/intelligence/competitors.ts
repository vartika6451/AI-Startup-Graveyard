/**
 * Competitor relationship classification with an explicit rule set. Every result carries a
 * reason and a basis:
 * - FACT: the relationship is listed in curated data (candidate id in `knownCompetitorIds`).
 * - INFERRED: derived from text overlap thresholds below. It is a heuristic, not a finding.
 * Same broad industry alone never yields a relationship.
 *
 * Rules, evaluated in order (P = problem similarity, S = solution similarity, C = customer
 * segment similarity, all token Jaccard in [0,1], threshold T = 0.25):
 *  1. P>=T and S>=T and candidate outcome SHUT_DOWN or PIVOTED -> HISTORICAL
 *  2. P>=T and S>=T and candidate founded within 2 years of referenceYear and active -> EMERGING
 *  3. P>=T and S>=T and candidate not shut down (customer segment must overlap when both known) -> DIRECT
 *  4. P>=T and S<T -> INDIRECT (same problem, different solution)
 *  5. S>=T and C>=T and P<T -> SUBSTITUTE (same solution used by the same customers for another need)
 *  6. same specific industry and C>=T, no P/S overlap -> ADJACENT
 *  7. otherwise no relationship (null).
 * A FACT link that no rule matches is reported as DIRECT with basis FACT.
 */
import { tokenJaccard } from "./normalize.ts";
import { mapIndustries } from "./taxonomy.ts";
import type { Outcome } from "./taxonomy.ts";

export const COMPETITOR_TYPES = ["DIRECT", "INDIRECT", "SUBSTITUTE", "ADJACENT", "HISTORICAL", "EMERGING"] as const;
export type CompetitorType = (typeof COMPETITOR_TYPES)[number];
export type CompetitorBasis = "FACT" | "INFERRED";

export const COMPETITOR_THRESHOLD = 0.25;

export interface CompetitorProfile {
  id?: string;
  name?: string | null;
  problem?: string | null;
  solution?: string | null;
  customerSegment?: string | null;
  industry?: string | null;
  outcome?: Outcome;
  foundedYear?: number | null;
  knownCompetitorIds?: string[];
}

export interface CompetitorRelationship {
  type: CompetitorType;
  basis: CompetitorBasis;
  reason: string;
}

function specificIndustries(v: string | null | undefined): string[] {
  return mapIndustries(v).filter((i) => i !== "OTHER" && i !== "UNKNOWN");
}

export function classifyCompetitor(
  subject: CompetitorProfile,
  candidate: CompetitorProfile,
  opts: { referenceYear?: number } = {},
): CompetitorRelationship | null {
  if (subject.id !== undefined && subject.id === candidate.id) return null;
  const T = COMPETITOR_THRESHOLD;
  const P = tokenJaccard(subject.problem, candidate.problem);
  const S = tokenJaccard(subject.solution, candidate.solution);
  const segKnown = !!subject.customerSegment && !!candidate.customerSegment;
  const C = tokenJaccard(subject.customerSegment, candidate.customerSegment);
  const outcome = candidate.outcome ?? "UNKNOWN";
  const fact = candidate.id !== undefined && (subject.knownCompetitorIds ?? []).includes(candidate.id);
  const basis: CompetitorBasis = fact ? "FACT" : "INFERRED";
  const factNote = fact ? " It is also listed as a competitor in the source data." : "";
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const overlap = P >= T && S >= T;

  let result: CompetitorRelationship | null = null;
  if (overlap && (outcome === "SHUT_DOWN" || outcome === "PIVOTED")) {
    result = { type: "HISTORICAL", basis, reason: `Problem (${pct(P)}) and solution (${pct(S)}) overlap, and the outcome is recorded as ${outcome}.${factNote}` };
  } else if (overlap && candidate.foundedYear != null && opts.referenceYear !== undefined
    && candidate.foundedYear >= opts.referenceYear - 2 && (outcome === "ACTIVE" || outcome === "UNKNOWN")) {
    result = { type: "EMERGING", basis, reason: `Problem (${pct(P)}) and solution (${pct(S)}) overlap, and it was founded in ${candidate.foundedYear}, within 2 years of ${opts.referenceYear}.${factNote}` };
  } else if (overlap && (!segKnown || C >= T)) {
    result = { type: "DIRECT", basis, reason: `Problem (${pct(P)}) and solution (${pct(S)}) overlap${segKnown ? ` and customer segments overlap (${pct(C)})` : ""}.${factNote}` };
  } else if (P >= T && S < T) {
    result = { type: "INDIRECT", basis, reason: `Addresses a similar problem (${pct(P)}) with a different solution (${pct(S)} overlap).${factNote}` };
  } else if (S >= T && C >= T && P < T) {
    result = { type: "SUBSTITUTE", basis, reason: `Similar solution (${pct(S)}) for the same customers (${pct(C)}) but a different stated problem (${pct(P)}).${factNote}` };
  } else if (C >= T) {
    const a = specificIndustries(subject.industry);
    const b = specificIndustries(candidate.industry);
    const shared = a.filter((x) => b.includes(x));
    if (shared.length > 0) {
      result = { type: "ADJACENT", basis, reason: `Same industry (${shared.join(", ")}) and overlapping customers (${pct(C)}) without problem or solution overlap.${factNote}` };
    }
  }
  if (result === null && fact) {
    result = { type: "DIRECT", basis: "FACT", reason: "Listed as a competitor in the source data. No text overlap was measured." };
  }
  return result;
}

export interface CompetitorEntry {
  id: string | null;
  name: string | null;
  relationship: CompetitorRelationship;
}

export function findCompetitors(
  subject: CompetitorProfile,
  candidates: readonly CompetitorProfile[],
  opts: { referenceYear?: number; limit?: number } = {},
): CompetitorEntry[] {
  const out: CompetitorEntry[] = [];
  for (const c of candidates) {
    const relationship = classifyCompetitor(subject, c, opts);
    if (relationship) out.push({ id: c.id ?? null, name: c.name ?? null, relationship });
  }
  const rank: Record<CompetitorType, number> = { DIRECT: 0, EMERGING: 1, HISTORICAL: 2, INDIRECT: 3, SUBSTITUTE: 4, ADJACENT: 5 };
  out.sort((a, b) =>
    rank[a.relationship.type] - rank[b.relationship.type] ||
    (a.id ?? "").localeCompare(b.id ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));
  return out.slice(0, Math.max(0, Math.min(opts.limit ?? 20, 100)));
}
