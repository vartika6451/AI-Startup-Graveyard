/**
 * Controlled vocabularies. Outcome, verification, source and event values mirror the Prisma
 * enums in prisma/schema.prisma (a test checks they stay in sync). Industry, funding stage
 * and business model type are stored as strings in the database, so their values are
 * defined here only. Written as `as const` arrays because node strip-types cannot run enums.
 */

export const OUTCOMES = ["UNKNOWN", "ACTIVE", "ACQUIRED", "SHUT_DOWN", "PIVOTED", "PUBLIC"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const VERIFICATION_STATUSES = ["UNVERIFIED", "PARTIALLY_VERIFIED", "VERIFIED", "DISPUTED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const SOURCE_TYPES = ["NEWS", "COMPANY_BLOG", "FILING", "POSTMORTEM", "INTERVIEW", "DATABASE", "OTHER"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const EVENT_TYPES = ["FOUNDED", "FUNDING", "LAUNCH", "PIVOT", "ACQUISITION", "LAYOFFS", "SHUTDOWN", "OTHER"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const OUTCOME_SCOPES = ["COMPANY", "PRODUCT"] as const;
export type OutcomeScope = (typeof OUTCOME_SCOPES)[number];

export const INDUSTRIES = [
  "FINTECH", "HEALTHCARE", "EDUCATION", "ECOMMERCE", "MEDIA_ENTERTAINMENT", "SOCIAL",
  "TRANSPORTATION", "ENTERPRISE_SOFTWARE", "HARDWARE_CONSUMER", "ON_DEMAND_SERVICES",
  "AI_ML", "REAL_ESTATE", "FOOD_AGRICULTURE", "ENERGY_CLIMATE", "TRAVEL", "OTHER", "UNKNOWN",
] as const;
export type Industry = (typeof INDUSTRIES)[number];

export const FUNDING_STAGES = [
  "BOOTSTRAPPED", "PRE_SEED", "SEED", "SERIES_A", "SERIES_B", "SERIES_C_PLUS", "PUBLIC", "UNKNOWN",
] as const;
export type FundingStage = (typeof FUNDING_STAGES)[number];

/** The 13 classifiable models, plus HYBRID (several strong signals) and UNKNOWN (no signal). */
export const BUSINESS_MODEL_TYPES = [
  "SAAS", "MARKETPLACE", "SUBSCRIPTION", "ADVERTISING", "TRANSACTION_FEE", "FREEMIUM",
  "HARDWARE", "ECOMMERCE", "ON_DEMAND", "API_PLATFORM", "LICENSING", "SERVICES", "ENTERPRISE_SALES",
  "HYBRID", "UNKNOWN",
] as const;
export type BusinessModelType = (typeof BUSINESS_MODEL_TYPES)[number];

export function isOneOf<T extends string>(values: readonly T[], v: unknown): v is T {
  return typeof v === "string" && (values as readonly string[]).includes(v);
}

const INDUSTRY_RULES: ReadonlyArray<readonly [Industry, readonly string[]]> = [
  ["FINTECH", ["fintech", "payment", "banking", "lending", "insurtech", "crypto", "finance"]],
  ["HEALTHCARE", ["health", "biotech", "medical", "diagnostic", "pharma", "wellness"]],
  ["EDUCATION", ["education", "edtech", "learning", "school", "tutoring"]],
  ["ECOMMERCE", ["e-commerce", "ecommerce", "retail", "flash sale", "online store"]],
  ["MEDIA_ENTERTAINMENT", ["media", "entertainment", "streaming", "gaming", "music", "video"]],
  ["SOCIAL", ["social network", "social media", "community", "messaging", "social"]],
  ["TRANSPORTATION", ["transport", "automotive", "mobility", "logistics", "ride"]],
  ["ENTERPRISE_SOFTWARE", ["enterprise", "b2b software", "saas", "devtools"]],
  ["HARDWARE_CONSUMER", ["hardware", "consumer goods", "device", "wearable"]],
  ["ON_DEMAND_SERVICES", ["on-demand", "on demand", "gig", "home services"]],
  ["AI_ML", ["artificial intelligence", "machine learning", "ai "]],
  ["REAL_ESTATE", ["real estate", "proptech", "housing"]],
  ["FOOD_AGRICULTURE", ["food", "agri", "restaurant", "grocery"]],
  ["ENERGY_CLIMATE", ["energy", "climate", "cleantech", "solar"]],
  ["TRAVEL", ["travel", "hospitality", "hotel", "tourism"]],
];

/**
 * Maps legacy free-text industry to a controlled value. A compound label such as
 * "Fintech & Payments" maps to its first matching rule in INDUSTRY_RULES order, so
 * `mapIndustries` is the better call when all matches matter. Empty text gives UNKNOWN;
 * non-empty text with no match gives OTHER (never guessed).
 */
export function mapIndustries(text: unknown): Industry[] {
  if (typeof text !== "string" || text.trim() === "") return ["UNKNOWN"];
  const t = ` ${text.normalize("NFKC").toLowerCase()} `;
  const hits: Industry[] = [];
  for (const [industry, keys] of INDUSTRY_RULES) {
    if (keys.some((k) => t.includes(k))) hits.push(industry);
  }
  return hits.length > 0 ? hits : ["OTHER"];
}

export function mapIndustry(text: unknown): Industry {
  return mapIndustries(text)[0];
}

export interface MapOutcomeOptions {
  /** True only when a source or event backs a shutdown claim for this startup. */
  hasEvidence?: boolean;
}

/**
 * Maps the legacy free-text status to a typed outcome.
 * Policy: "Failed" (or similar) becomes SHUT_DOWN only when the caller states there is
 * evidence of a shutdown. Without evidence it stays UNKNOWN, because "failed" in legacy data
 * is an unsourced label and can mean a shutdown, a fire sale, a pivot or a product closure.
 * "Acquired" is never a failure. Note: the SQL backfill in the migration is more permissive
 * (Failed -> SHUT_DOWN) for compatibility; this runtime policy is the stricter one used for
 * any new classification.
 */
export function mapOutcome(status: unknown, opts: MapOutcomeOptions = {}): Outcome {
  if (typeof status !== "string") return "UNKNOWN";
  const s = status.normalize("NFKC").trim().toLowerCase();
  if (s === "") return "UNKNOWN";
  if (/\b(acquired|acquisition|acqui-?hired|merged)\b/.test(s)) return "ACQUIRED";
  if (/\b(ipo|public|listed)\b/.test(s)) return "PUBLIC";
  if (/\bpivot(ed)?\b/.test(s)) return "PIVOTED";
  if (/\b(active|operating|successful|running)\b/.test(s)) return "ACTIVE";
  if (/\b(failed|failure|shut ?down|closed|defunct|bankrupt)\b/.test(s)) {
    return opts.hasEvidence === true ? "SHUT_DOWN" : "UNKNOWN";
  }
  return "UNKNOWN";
}

export function mapFundingStage(text: unknown): FundingStage {
  if (typeof text !== "string") return "UNKNOWN";
  const s = text.normalize("NFKC").toLowerCase().replace(/[-_]/g, " ");
  if (/bootstrap/.test(s)) return "BOOTSTRAPPED";
  if (/pre ?seed/.test(s)) return "PRE_SEED";
  if (/series ?a\b/.test(s)) return "SERIES_A";
  if (/series ?b\b/.test(s)) return "SERIES_B";
  if (/series ?[c-z]\b|growth|late stage/.test(s)) return "SERIES_C_PLUS";
  if (/\bseed\b/.test(s)) return "SEED";
  if (/\b(ipo|public)\b/.test(s)) return "PUBLIC";
  return "UNKNOWN";
}
