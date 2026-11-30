/**
 * StartupMatchingService: normalise a user idea, extract characteristics through an injected
 * extractor (production: analytics.getIdeaBreakdown, so the heuristic engine is reused and
 * not duplicated), retrieve candidates (keyword plus embedding), filter, score and rank.
 *
 * AI note: no LLM is called here. If an LLM is ever used for extraction, its output must be
 * parsed by a validator (like the request schemas) before reaching this service, it must not
 * be able to set weights, and the call must be recorded in AIUsage.
 */
import { classifyBusinessModel } from "../business-model.ts";
import { DEFAULT_WEIGHTS, DISCLAIMER, MATCHING_ALGORITHM_VERSION, rankCandidates, resolveWeights } from "../matching.ts";
import type { MatchResult, StartupProfile, Weights } from "../matching.ts";
import { normalizeText } from "../normalize.ts";
import { toProfile } from "../types.ts";
import type { CatalogRepo, SearchFilters, StartupRecord } from "../types.ts";
import { applyFilters } from "./discovery.ts";
import type { SemanticSearchService } from "./semantic-search.ts";

export interface IdeaCharacteristics {
  industry?: string | null;
  targetAudience?: string | null;
  businessModel?: string | null;
  revenueModel?: string | null;
  technologyCategory?: string | null;
}

export type IdeaExtractor = (text: string) => IdeaCharacteristics;

export interface MatchRequest {
  name: string;
  description: string;
  filters?: SearchFilters;
}

export interface MatchResponse {
  algorithmVersion: string;
  results: MatchResult[];
  candidatesConsidered: number;
  semantic: { used: boolean; reason: string };
  weights: Weights;
  disclaimer: string;
}

export interface MatchingDeps {
  catalog: CatalogRepo;
  semantic: SemanticSearchService;
  extractor: IdeaExtractor;
  /** Server config only. Validated at construction. */
  weights?: Weights;
  keywordLimit?: number;
}

const GENERIC = new Set(["", "unknown", "general", "n/a", "none"]);
const clean = (v: string | null | undefined): string | null => {
  if (typeof v !== "string") return null;
  return GENERIC.has(v.trim().toLowerCase()) ? null : v;
};

export class StartupMatchingService {
  private deps: MatchingDeps;
  private weights: Weights;

  constructor(deps: MatchingDeps) {
    this.deps = deps;
    this.weights = deps.weights ? resolveWeights(deps.weights) : { ...DEFAULT_WEIGHTS };
  }

  /** `request` is untrusted. Only name, description and filters are read from it. */
  async match(request: MatchRequest, opts: { limit?: number; signal?: AbortSignal } = {}): Promise<MatchResponse> {
    const name = normalizeText(request.name, 200);
    const desc = normalizeText(request.description, 5000);
    const text = `${name.text} ${desc.text}`.trim();
    const base = { algorithmVersion: MATCHING_ALGORITHM_VERSION, weights: this.weights, disclaimer: DISCLAIMER };
    if (desc.tokens.length === 0 && name.tokens.length === 0) {
      return { ...base, results: [], candidatesConsidered: 0, semantic: { used: false, reason: "lexical only: empty input" } };
    }

    let traits: IdeaCharacteristics = {};
    try {
      traits = this.deps.extractor(text) ?? {};
    } catch {
      traits = {};
    }
    const businessModel = clean(traits.businessModel) ?? (classifyBusinessModel(text).primary !== "UNKNOWN" ? text : null);
    const query: StartupProfile = {
      name: name.text,
      problem: desc.text,
      solution: null,
      customerSegment: clean(traits.targetAudience),
      industry: clean(traits.industry),
      businessModel,
      revenueModel: clean(traits.revenueModel),
      technology: clean(traits.technologyCategory),
      geography: null,
    };

    const sem = await this.deps.semantic.search(text, { topK: 20, signal: opts.signal });
    const keywordRows = await this.deps.catalog.findCandidates({ terms: [...new Set([...name.tokens, ...desc.tokens])].slice(0, 30), limit: this.deps.keywordLimit ?? 200 });
    const semanticRows = sem.hits.length > 0 ? await this.deps.catalog.getByIds(sem.hits.map((h) => h.startupId)) : [];
    const byId = new Map<string, StartupRecord>();
    for (const r of [...keywordRows, ...semanticRows]) if (!byId.has(r.id)) byId.set(r.id, r);
    const filtered = applyFilters([...byId.values()], request.filters ?? {});

    const vectors = sem.queryVector ? await this.deps.semantic.vectorsFor(filtered, sem.stored) : new Map<string, number[]>();
    if (sem.queryVector) query.embedding = sem.queryVector;
    const profiles = filtered.map((r) => toProfile(r, vectors.get(r.id) ?? null));
    const results = rankCandidates(query, profiles, { weights: this.weights, limit: opts.limit ?? 10 });
    const semanticUsed = results.some((r) => r.semantic.used);
    return {
      ...base,
      results,
      candidatesConsidered: filtered.length,
      semantic: semanticUsed ? { used: true, reason: "ok" } : { used: false, reason: sem.used ? "embeddings unavailable for the compared startups, scored lexically" : sem.reason },
    };
  }
}
