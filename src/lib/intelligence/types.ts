/**
 * Shared record and repository shapes for the intelligence services. Services depend only on
 * these interfaces. Prisma adapters (a later feature) implement them in separate *-repo.ts
 * files, so everything here can be tested with in-memory fakes.
 */
import type { BusinessModelType, FundingStage, Industry, Outcome, VerificationStatus } from "./taxonomy.ts";
import type { StartupProfile } from "./matching.ts";

export interface StartupRecord {
  id: string;
  name: string;
  description: string;
  industry: string | null;
  businessModel: string | null;
  businessModelType?: BusinessModelType | null;
  revenueModel?: string | null;
  targetAudience?: string | null;
  country?: string | null;
  fundingStage?: FundingStage | null;
  fundingRaised?: number | null;
  foundedYear?: number | null;
  closedYear?: number | null;
  website?: string | null;
  outcome?: Outcome;
  verificationStatus?: VerificationStatus;
  technologies?: string[];
  aliases?: string[];
  sourceCount?: number;
  sources?: Array<{ id: string; url: string }>;
  /** Legacy free-text status, kept for display only. */
  status?: string | null;
  /** Optional dedicated texts. When absent, `description` is used as the problem text. */
  problem?: string | null;
  solution?: string | null;
  knownCompetitorIds?: string[];
}

export interface SearchFilters {
  industry?: Industry;
  outcome?: Outcome;
  fundingStage?: FundingStage;
  country?: string;
  businessModel?: BusinessModelType;
}

export interface CatalogRepo {
  /**
   * Coarse candidate retrieval (production: full-text search plus filters, always bounded by
   * `limit`). The service re-applies filters, so a repo that over-returns is safe.
   * With `prefix` true a term matches any word that starts with it (for suggestions).
   * Soft-deleted rows must not be returned.
   */
  findCandidates(opts: { terms: string[]; limit: number; prefix?: boolean }): Promise<StartupRecord[]>;
  getByIds(ids: string[]): Promise<StartupRecord[]>;
}

/**
 * Maps a stored record to a matching profile. Honest mapping: the schema has no separate
 * problem or solution column, so `description` is the problem text and `solution` stays
 * unavailable unless the record carries one.
 */
export function toProfile(r: StartupRecord, embedding?: number[] | null): StartupProfile {
  return {
    id: r.id,
    name: r.name,
    problem: r.problem ?? r.description,
    solution: r.solution ?? null,
    customerSegment: r.targetAudience ?? null,
    industry: r.industry ?? null,
    businessModel: r.businessModel ?? (r.businessModelType && r.businessModelType !== "UNKNOWN" ? r.businessModelType : null),
    revenueModel: r.revenueModel ?? null,
    technology: r.technologies && r.technologies.length > 0 ? r.technologies.join(" ") : null,
    geography: r.country ?? null,
    embedding: embedding ?? null,
    verificationStatus: r.verificationStatus ?? "UNVERIFIED",
    sources: r.sources ?? [],
  };
}
