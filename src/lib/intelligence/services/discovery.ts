/**
 * StartupDiscoveryService: filtered, sorted, paginated search and name suggestions.
 * Repositories do coarse candidate retrieval; this service applies filters, relevance,
 * sorting and pagination so the behaviour is the same for every repo and is unit tested.
 */
import { classifyBusinessModel } from "../business-model.ts";
import { cleanText, tokenize } from "../normalize.ts";
import { mapIndustries } from "../taxonomy.ts";
import type { CatalogRepo, SearchFilters, StartupRecord } from "../types.ts";

export const MAX_PAGE_SIZE = 50;
export const CANDIDATE_CAP = 500;

export type SearchSort = "relevance" | "name_asc" | "name_desc" | "founded_desc" | "founded_asc" | "funding_desc" | "funding_asc";

export interface SearchParams extends SearchFilters {
  q?: string;
  sort?: SearchSort;
  page?: number;
  pageSize?: number;
}

export interface SearchResult {
  items: Array<StartupRecord & { relevance: number }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when the candidate cap was reached, so `total` may undercount. */
  truncated: boolean;
}

export interface HistoryEntry {
  id: string;
  query: string;
  filters: SearchFilters | null;
  createdAt: Date;
}

/** Every method must scope by userId. */
export interface SearchHistoryRepo {
  add(userId: string, query: string, filters: SearchFilters | null): Promise<void>;
  list(userId: string, limit: number): Promise<HistoryEntry[]>;
}

export function applyFilters(records: readonly StartupRecord[], f: SearchFilters): StartupRecord[] {
  return records.filter((r) => {
    if (f.industry && !mapIndustries(r.industry).includes(f.industry)) return false;
    if (f.outcome && (r.outcome ?? "UNKNOWN") !== f.outcome) return false;
    if (f.fundingStage && (r.fundingStage ?? "UNKNOWN") !== f.fundingStage) return false;
    if (f.country && cleanText(r.country ?? "") !== cleanText(f.country)) return false;
    if (f.businessModel) {
      const type = r.businessModelType && r.businessModelType !== "UNKNOWN"
        ? [r.businessModelType]
        : classifyBusinessModel(r.businessModel ?? "").types;
      if (!type.includes(f.businessModel)) return false;
    }
    return true;
  });
}

function relevance(r: StartupRecord, qTokens: string[]): number {
  if (qTokens.length === 0) return 0;
  const name = new Set(tokenize([r.name, ...(r.aliases ?? [])].join(" ")));
  const desc = new Set(tokenize(r.description));
  let n = 0;
  let d = 0;
  for (const t of qTokens) {
    if (name.has(t)) n++;
    if (desc.has(t)) d++;
  }
  return Math.round(((0.6 * n + 0.4 * d) / qTokens.length) * 1000) / 1000;
}

function cmpText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class StartupDiscoveryService {
  private catalog: CatalogRepo;
  private history: SearchHistoryRepo | null;

  constructor(catalog: CatalogRepo, history: SearchHistoryRepo | null = null) {
    this.catalog = catalog;
    this.history = history;
  }

  async search(params: SearchParams, userId: string | null = null): Promise<SearchResult> {
    const pageSize = Math.max(1, Math.min(Math.floor(params.pageSize ?? 20), MAX_PAGE_SIZE));
    const page = Math.max(1, Math.floor(params.page ?? 1));
    const q = cleanText(params.q ?? "", 200);
    const qTokens = tokenize(q);
    const filters: SearchFilters = {
      industry: params.industry, outcome: params.outcome, fundingStage: params.fundingStage,
      country: params.country, businessModel: params.businessModel,
    };
    const raw = await this.catalog.findCandidates({ terms: qTokens, limit: CANDIDATE_CAP });
    const truncated = raw.length >= CANDIDATE_CAP;
    let rows = applyFilters(raw.slice(0, CANDIDATE_CAP), filters).map((r) => ({ ...r, relevance: relevance(r, qTokens) }));
    if (qTokens.length > 0) rows = rows.filter((r) => r.relevance > 0);

    const sort = params.sort ?? "relevance";
    const byName = (a: StartupRecord, b: StartupRecord) => cmpText(a.name.toLowerCase(), b.name.toLowerCase()) || cmpText(a.id, b.id);
    const nullsLast = (get: (r: StartupRecord) => number | null | undefined, dir: 1 | -1) =>
      (a: StartupRecord, b: StartupRecord) => {
        const x = get(a);
        const y = get(b);
        if (x == null && y == null) return byName(a, b);
        if (x == null) return 1;
        if (y == null) return -1;
        return (x - y) * dir || byName(a, b);
      };
    const sorters: Record<SearchSort, (a: StartupRecord & { relevance: number }, b: StartupRecord & { relevance: number }) => number> = {
      relevance: (a, b) => b.relevance - a.relevance || byName(a, b),
      name_asc: byName,
      name_desc: (a, b) => byName(b, a),
      founded_desc: nullsLast((r) => r.foundedYear, -1),
      founded_asc: nullsLast((r) => r.foundedYear, 1),
      funding_desc: nullsLast((r) => r.fundingRaised, -1),
      funding_asc: nullsLast((r) => r.fundingRaised, 1),
    };
    rows.sort(sorters[sort] ?? sorters.relevance);

    const total = rows.length;
    const items = rows.slice((page - 1) * pageSize, page * pageSize);
    if (this.history && userId && q !== "") {
      const active: SearchFilters = {};
      for (const [k, v] of Object.entries(filters)) if (v !== undefined) (active as Record<string, unknown>)[k] = v;
      await this.history.add(userId, q, Object.keys(active).length > 0 ? active : null);
    }
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize), truncated };
  }

  async suggestions(q: string, limit = 8): Promise<string[]> {
    const prefix = cleanText(q, 100);
    if (prefix.length < 2) return [];
    const cap = Math.max(1, Math.min(limit, 10));
    const raw = await this.catalog.findCandidates({ terms: [prefix], limit: CANDIDATE_CAP, prefix: true });
    const out = new Set<string>();
    for (const r of raw) {
      for (const label of [r.name, ...(r.aliases ?? [])]) {
        const l = cleanText(label);
        if (l.startsWith(prefix) || l.split(" ").some((w) => w.startsWith(prefix))) out.add(label);
      }
    }
    return [...out].sort((a, b) => cmpText(a.toLowerCase(), b.toLowerCase())).slice(0, cap);
  }

  async recentSearches(userId: string, limit = 20): Promise<HistoryEntry[]> {
    if (!this.history) return [];
    return this.history.list(userId, Math.max(1, Math.min(limit, 50)));
  }
}
