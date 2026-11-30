/**
 * Maps a database row (shape of the Prisma Startup select used by the adapters) to a
 * StartupRecord. Pure, so it is unit tested without Prisma. Enum-like columns that are plain
 * strings in the database (businessModelType, fundingStage) are checked against the taxonomy
 * and dropped to null when they hold an unknown value.
 */
import { BUSINESS_MODEL_TYPES, FUNDING_STAGES, OUTCOMES, VERIFICATION_STATUSES, isOneOf, mapOutcome } from "./taxonomy.ts";
import type { StartupRecord } from "./types.ts";

export interface StartupRow {
  id: string;
  name: string;
  description: string;
  industry: string;
  businessModel: string;
  status: string;
  fundingRaised: number;
  foundedYear: number;
  closedYear: number | null;
  website: string | null;
  country: string | null;
  targetAudience: string | null;
  revenueModel: string | null;
  businessModelType: string | null;
  fundingStage: string | null;
  outcome: string;
  verificationStatus: string;
  technologies: string[];
  aliases?: Array<{ alias: string }>;
  sources?: Array<{ id: string; url: string }>;
  _count?: { sources: number };
}

export function toStartupRecord(row: StartupRow): StartupRecord {
  const sourceCount = row._count?.sources ?? row.sources?.length ?? 0;
  const stored = isOneOf(OUTCOMES, row.outcome) ? row.outcome : "UNKNOWN";
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    industry: row.industry,
    businessModel: row.businessModel,
    businessModelType: isOneOf(BUSINESS_MODEL_TYPES, row.businessModelType) ? row.businessModelType : null,
    revenueModel: row.revenueModel,
    targetAudience: row.targetAudience,
    country: row.country,
    fundingStage: isOneOf(FUNDING_STAGES, row.fundingStage) ? row.fundingStage : null,
    // Stored value is in millions of USD (see schema.prisma).
    fundingRaised: Number.isFinite(row.fundingRaised) ? row.fundingRaised : null,
    foundedYear: row.foundedYear,
    closedYear: row.closedYear,
    website: row.website,
    // UNKNOWN falls back to the strict legacy mapping (a bare "Failed" stays UNKNOWN).
    // A stored SHUT_DOWN without any attached source is not trusted (no claim without a source).
    outcome: stored === "SHUT_DOWN" && sourceCount === 0 ? "UNKNOWN" : stored !== "UNKNOWN" ? stored : mapOutcome(row.status),
    verificationStatus: isOneOf(VERIFICATION_STATUSES, row.verificationStatus) ? row.verificationStatus : "UNVERIFIED",
    technologies: row.technologies ?? [],
    aliases: (row.aliases ?? []).map((a) => a.alias),
    sourceCount,
    sources: row.sources ?? [],
    status: row.status,
  };
}
