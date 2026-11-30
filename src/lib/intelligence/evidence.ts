/**
 * Evidence helpers: source validation, URL canonicalisation, duplicate detection, conflict
 * grouping and a completeness score. All source input is untrusted. Nothing here fetches a URL.
 */
import { cleanText } from "./normalize.ts";
import { SOURCE_TYPES, isOneOf } from "./taxonomy.ts";
import type { SourceType } from "./taxonomy.ts";
import { checkPublicHttpsUrl } from "./url-safety.ts";

export const SOURCE_LIMITS = { url: 2048, publisher: 200, title: 500, excerpt: 2000, claimKey: 100 } as const;

export interface SourceInput {
  url: unknown;
  publisher?: unknown;
  title?: unknown;
  publishedAt?: unknown;
  sourceType?: unknown;
  excerpt?: unknown;
  claimKey?: unknown;
  confidence?: unknown;
}

export interface ValidSource {
  url: string;
  canonicalUrl: string;
  publisher: string | null;
  title: string | null;
  publishedAt: string | null;
  sourceType: SourceType;
  excerpt: string | null;
  claimKey: string | null;
  confidence: number | null;
}

export type SourceValidation = { ok: true; value: ValidSource } | { ok: false; issues: string[] };

const TRACKING_PARAM = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src)$/i;

export function canonicalizeUrl(url: URL): string {
  const u = new URL(url.toString());
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  if (u.port === "443") u.port = "";
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k));
  params.sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  u.search = "";
  for (const [k, v] of params) u.searchParams.append(k, v);
  let path = u.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  u.pathname = path;
  return u.toString();
}

/** Strips control characters and HTML tags, keeps case, collapses whitespace, enforces a max length. */
function plain(v: unknown, max: number, field: string, issues: string[]): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") {
    issues.push(`${field} must be a string`);
    return null;
  }
  if (v.length > max * 4) {
    issues.push(`${field} is too long`);
    return null;
  }
  // Same cleaning classes as cleanText, but case is preserved.
  const preserved = v
    .normalize("NFKC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?[a-z!][^>]*>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (preserved.length > max) {
    issues.push(`${field} must be at most ${max} characters`);
    return null;
  }
  return preserved === "" ? null : preserved;
}

export function validateSourceInput(input: SourceInput): SourceValidation {
  const issues: string[] = [];
  const check = checkPublicHttpsUrl(input.url, SOURCE_LIMITS.url);
  if (!check.ok) issues.push(`url: ${check.reason}`);
  const publisher = plain(input.publisher, SOURCE_LIMITS.publisher, "publisher", issues);
  const title = plain(input.title, SOURCE_LIMITS.title, "title", issues);
  const excerpt = plain(input.excerpt, SOURCE_LIMITS.excerpt, "excerpt", issues);

  let sourceType: SourceType = "OTHER";
  if (input.sourceType !== undefined && input.sourceType !== null) {
    if (isOneOf(SOURCE_TYPES, input.sourceType)) sourceType = input.sourceType;
    else issues.push("sourceType is not a known source type");
  }
  let claimKey: string | null = null;
  if (input.claimKey !== undefined && input.claimKey !== null && input.claimKey !== "") {
    if (typeof input.claimKey === "string" && input.claimKey.length <= SOURCE_LIMITS.claimKey && /^[a-z][a-z0-9_]*:[A-Za-z0-9_.-]+$/.test(input.claimKey)) claimKey = input.claimKey;
    else issues.push("claimKey must look like 'outcome:SHUT_DOWN'");
  }
  let publishedAt: string | null = null;
  if (input.publishedAt !== undefined && input.publishedAt !== null && input.publishedAt !== "") {
    const t = typeof input.publishedAt === "string" || input.publishedAt instanceof Date ? Date.parse(String(input.publishedAt instanceof Date ? input.publishedAt.toISOString() : input.publishedAt)) : NaN;
    if (Number.isFinite(t)) publishedAt = new Date(t).toISOString();
    else issues.push("publishedAt is not a valid date");
  }
  let confidence: number | null = null;
  if (input.confidence !== undefined && input.confidence !== null) {
    if (typeof input.confidence === "number" && Number.isFinite(input.confidence) && input.confidence >= 0 && input.confidence <= 1) confidence = input.confidence;
    else issues.push("confidence must be a number between 0 and 1");
  }
  if (issues.length > 0 || !check.ok) return { ok: false, issues };
  return {
    ok: true,
    value: { url: check.url.toString(), canonicalUrl: canonicalizeUrl(check.url), publisher, title, publishedAt, sourceType, excerpt, claimKey, confidence },
  };
}

/** Groups of indexes (size >= 2) that are the same source by canonical URL or by title plus publisher. */
export function findDuplicateSources(sources: ReadonlyArray<Pick<ValidSource, "canonicalUrl" | "title" | "publisher">>): number[][] {
  const parent = sources.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  sources.forEach((s, i) => {
    const u = byUrl.get(s.canonicalUrl);
    if (u !== undefined) union(i, u); else byUrl.set(s.canonicalUrl, i);
    if (s.title && s.publisher) {
      const key = `${cleanText(s.title)}|${cleanText(s.publisher)}`;
      const t = byTitle.get(key);
      if (t !== undefined) union(i, t); else byTitle.set(key, i);
    }
  });
  const groups = new Map<number, number[]>();
  sources.forEach((_, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

export interface Claim {
  claimKey: string;
  value: string;
  sourceId: string | null;
}

export interface ClaimGroup {
  claimKey: string;
  /** True when more than one distinct value was claimed. */
  conflicting: boolean;
  /** Every claim is retained, in input order. Nothing is resolved or dropped. */
  claims: Claim[];
  distinctValues: string[];
}

export function groupClaims(claims: readonly Claim[]): ClaimGroup[] {
  const map = new Map<string, Claim[]>();
  for (const c of claims) map.set(c.claimKey, [...(map.get(c.claimKey) ?? []), c]);
  return [...map.entries()].map(([claimKey, list]) => {
    const distinct = [...new Set(list.map((c) => cleanText(c.value)))];
    return { claimKey, conflicting: distinct.length > 1, claims: list, distinctValues: distinct };
  });
}

export interface CompletenessInput {
  description?: string | null;
  industry?: string | null;
  businessModelType?: string | null;
  revenueModel?: string | null;
  targetAudience?: string | null;
  country?: string | null;
  fundingStage?: string | null;
  fundingRaised?: number | null;
  foundedYear?: number | null;
  outcome?: string | null;
  website?: string | null;
  sourceCount?: number;
}

/** Fields counted by completenessScore, equally weighted. */
export const COMPLETENESS_FIELDS = [
  "description", "industry", "businessModelType", "revenueModel", "targetAudience", "country",
  "fundingStage", "fundingRaised", "foundedYear", "outcome", "website", "sources",
] as const;

/**
 * completenessScore = defined fields / 12, where a field is defined when it is a non-blank
 * string, a finite number, or (sources) sourceCount >= 1. outcome UNKNOWN, fundingStage UNKNOWN
 * and businessModelType UNKNOWN count as not defined. Equal weights, range 0..1, rounded to 3 places.
 * It measures how much is recorded, not whether any of it is correct.
 */
export function completenessScore(s: CompletenessInput): { score: number; present: string[]; missing: string[] } {
  const str = (v: string | null | undefined, unknownToken?: string) =>
    typeof v === "string" && v.trim() !== "" && (unknownToken === undefined || v !== unknownToken);
  const num = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v);
  const checks: Record<(typeof COMPLETENESS_FIELDS)[number], boolean> = {
    description: str(s.description),
    industry: str(s.industry),
    businessModelType: str(s.businessModelType, "UNKNOWN"),
    revenueModel: str(s.revenueModel),
    targetAudience: str(s.targetAudience),
    country: str(s.country),
    fundingStage: str(s.fundingStage, "UNKNOWN"),
    fundingRaised: num(s.fundingRaised),
    foundedYear: num(s.foundedYear),
    outcome: str(s.outcome, "UNKNOWN"),
    website: str(s.website),
    sources: (s.sourceCount ?? 0) >= 1,
  };
  const present = COMPLETENESS_FIELDS.filter((f) => checks[f]);
  const missing = COMPLETENESS_FIELDS.filter((f) => !checks[f]);
  return { score: Math.round((present.length / COMPLETENESS_FIELDS.length) * 1000) / 1000, present: [...present], missing: [...missing] };
}
