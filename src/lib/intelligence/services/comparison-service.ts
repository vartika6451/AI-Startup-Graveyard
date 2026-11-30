/**
 * ComparisonService: side by side comparison of 2 to 6 stored startups, CSV export, and
 * owner scoped saved comparisons. Missing values are reported as null (shown as
 * "unavailable"), never filled in. Non-owners get NOT_FOUND, not FORBIDDEN, so ids cannot be probed.
 */
import { completenessScore } from "../evidence.ts";
import type { StartupRecord } from "../types.ts";
import type { CatalogRepo } from "../types.ts";
import { ServiceError } from "./errors.ts";

export const UNAVAILABLE = "unavailable";
export const MIN_COMPARE = 2;
export const MAX_COMPARE = 6;

export interface SavedComparison {
  id: string;
  userId: string;
  startupIds: string[];
  title: string | null;
  createdAt: Date;
}

/** Every method must scope by userId, and treat soft-deleted rows as absent. */
export interface ComparisonRepo {
  create(userId: string, data: { startupIds: string[]; title: string | null }): Promise<SavedComparison>;
  listByUser(userId: string, limit: number): Promise<SavedComparison[]>;
  getForUser(id: string, userId: string): Promise<SavedComparison | null>;
  deleteForUser(id: string, userId: string): Promise<boolean>;
}

export type CellValue = string | number | null;

export const COMPARE_FIELDS = [
  "name", "industry", "businessModel", "revenueModel", "targetAudience", "country", "fundingStage",
  "fundingRaised", "foundedYear", "closedYear", "outcome", "verificationStatus", "sourceCount", "completeness",
] as const;
export type CompareField = (typeof COMPARE_FIELDS)[number];

export interface ComparisonResult {
  startups: Array<{ id: string; name: string }>;
  /** field -> one value per startup, in the same order as `startups`. null means unavailable. */
  rows: Array<{ field: CompareField; values: CellValue[] }>;
  missingStartupIds: string[];
}

function value(r: StartupRecord, f: CompareField): CellValue {
  const blank = (v: string | null | undefined) => (typeof v === "string" && v.trim() !== "" ? v : null);
  switch (f) {
    case "name": return r.name;
    case "industry": return blank(r.industry);
    case "businessModel": return blank(r.businessModel);
    case "revenueModel": return blank(r.revenueModel);
    case "targetAudience": return blank(r.targetAudience);
    case "country": return blank(r.country);
    case "fundingStage": return r.fundingStage && r.fundingStage !== "UNKNOWN" ? r.fundingStage : null;
    case "fundingRaised": return typeof r.fundingRaised === "number" && Number.isFinite(r.fundingRaised) ? r.fundingRaised : null;
    case "foundedYear": return r.foundedYear ?? null;
    case "closedYear": return r.closedYear ?? null;
    case "outcome": return r.outcome && r.outcome !== "UNKNOWN" ? r.outcome : null;
    case "verificationStatus": return r.verificationStatus ?? "UNVERIFIED";
    case "sourceCount": return r.sourceCount ?? r.sources?.length ?? 0;
    case "completeness":
      return completenessScore({
        description: r.description, industry: r.industry, businessModelType: r.businessModelType,
        revenueModel: r.revenueModel, targetAudience: r.targetAudience, country: r.country,
        fundingStage: r.fundingStage, fundingRaised: r.fundingRaised, foundedYear: r.foundedYear,
        outcome: r.outcome, website: r.website, sourceCount: r.sourceCount ?? r.sources?.length ?? 0,
      }).score;
  }
}

/** One CSV cell. Strings starting with = + - @ tab or CR (after leading spaces) get a leading apostrophe. */
export function csvCell(v: CellValue): string {
  if (v === null) return UNAVAILABLE;
  let s = typeof v === "number" ? String(v) : v;
  if (typeof v === "string" && /^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(result: ComparisonResult): string {
  const header = ["field", ...result.startups.map((s) => s.name)].map(csvCell);
  const lines = [header.join(",")];
  for (const row of result.rows) lines.push([row.field, ...row.values].map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}

export class ComparisonService {
  private catalog: CatalogRepo;
  private repo: ComparisonRepo;

  constructor(catalog: CatalogRepo, repo: ComparisonRepo) {
    this.catalog = catalog;
    this.repo = repo;
  }

  async compare(ids: string[]): Promise<ComparisonResult> {
    const unique = [...new Set(ids)];
    if (unique.length < MIN_COMPARE || unique.length > MAX_COMPARE) {
      throw new ServiceError("INVALID", `compare between ${MIN_COMPARE} and ${MAX_COMPARE} distinct startups`);
    }
    const found = await this.catalog.getByIds(unique);
    const byId = new Map(found.map((r) => [r.id, r]));
    const present = unique.filter((id) => byId.has(id)).map((id) => byId.get(id) as StartupRecord);
    const missingStartupIds = unique.filter((id) => !byId.has(id));
    if (present.length < MIN_COMPARE) throw new ServiceError("NOT_FOUND", "startups not found");
    return {
      startups: present.map((r) => ({ id: r.id, name: r.name })),
      rows: COMPARE_FIELDS.map((field) => ({ field, values: present.map((r) => value(r, field)) })),
      missingStartupIds,
    };
  }

  async save(userId: string, ids: string[], title?: string | null): Promise<SavedComparison> {
    return this.saveResult(userId, await this.compare(ids), title);
  }

  /** Saves an already computed comparison, avoiding a second catalog read. */
  async saveResult(userId: string, result: ComparisonResult, title?: string | null): Promise<SavedComparison> {
    if (result.missingStartupIds.length > 0) throw new ServiceError("NOT_FOUND", "startups not found");
    return this.repo.create(userId, { startupIds: result.startups.map((s) => s.id), title: title ?? null });
  }

  list(userId: string, limit = 20): Promise<SavedComparison[]> {
    return this.repo.listByUser(userId, Math.max(1, Math.min(limit, 50)));
  }

  async get(userId: string, id: string): Promise<{ saved: SavedComparison; result: ComparisonResult }> {
    const saved = await this.repo.getForUser(id, userId);
    if (!saved) throw new ServiceError("NOT_FOUND", "comparison not found");
    return { saved, result: await this.compare(saved.startupIds) };
  }

  async remove(userId: string, id: string): Promise<void> {
    const ok = await this.repo.deleteForUser(id, userId);
    if (!ok) throw new ServiceError("NOT_FOUND", "comparison not found");
  }
}
