/**
 * Semantic leg of retrieval. Degrades to "not used" (with a reason) whenever the provider is
 * disabled, fails, times out or returns nothing usable. It never throws for provider errors.
 * Note: user text is sent to the provider when one is enabled. Provider "local" is lexical.
 */
import { contentHash, cosineSimilarity } from "../embedding.ts";
import type { EmbeddingProvider } from "../embedding.ts";
import type { StartupRecord } from "../types.ts";

export interface StoredVector {
  startupId: string;
  vector: number[];
  contentHash: string;
}

export interface EmbeddingStore {
  /** All vectors for this provider identity. Production should bound this (see audit: linear scan is fine at current scale). */
  listVectors(provider: Pick<EmbeddingProvider, "id" | "model" | "version">): Promise<StoredVector[]>;
}

export interface SemanticHit {
  startupId: string;
  similarity: number;
}

export interface SemanticSearchResult {
  hits: SemanticHit[];
  queryVector: number[] | null;
  used: boolean;
  reason: string;
  /** Vectors loaded by this search, reusable by vectorsFor so one request reads the store once. */
  stored?: StoredVector[];
}

/** Text embedded for a stored startup. Must stay stable, because its hash detects stale vectors. */
export function embeddingText(r: Pick<StartupRecord, "name" | "description" | "problem" | "solution">): string {
  return [r.name, r.problem ?? r.description, r.solution ?? ""].join(". ").trim();
}

export class SemanticSearchService {
  private provider: EmbeddingProvider;
  private store: EmbeddingStore | null;

  constructor(provider: EmbeddingProvider, store: EmbeddingStore | null) {
    this.provider = provider;
    this.store = store;
  }

  async embedQuery(text: string, signal?: AbortSignal): Promise<{ vector: number[] | null; reason: string }> {
    const disabled = (this.provider as { reason?: string }).reason;
    try {
      const res = await this.provider.embed([text], { signal });
      if (res === null) return { vector: null, reason: disabled ?? "embedding provider disabled" };
      if (res.length !== 1) return { vector: null, reason: "embedding provider returned an unexpected result" };
      return { vector: res[0], reason: "ok" };
    } catch {
      return { vector: null, reason: "embedding provider unavailable" };
    }
  }

  async search(text: string, opts: { topK?: number; minSimilarity?: number; signal?: AbortSignal } = {}): Promise<SemanticSearchResult> {
    const { vector, reason } = await this.embedQuery(text, opts.signal);
    if (vector === null) return { hits: [], queryVector: null, used: false, reason: `lexical only: ${reason}` };
    if (!this.store) return { hits: [], queryVector: vector, used: false, reason: "lexical only: no embedding store configured" };
    const stored = await this.store.listVectors(this.provider);
    const min = opts.minSimilarity ?? 0.01;
    const hits = stored
      .filter((s) => s.vector.length === vector.length)
      .map((s) => ({ startupId: s.startupId, similarity: cosineSimilarity(vector, s.vector) }))
      .filter((h) => h.similarity >= min)
      .sort((a, b) => b.similarity - a.similarity || a.startupId.localeCompare(b.startupId))
      .slice(0, Math.max(1, Math.min(opts.topK ?? 20, 100)));
    return { hits, stored, queryVector: vector, used: true, reason: hits.length > 0 ? "ok" : "no stored vectors matched" };
  }

  /** Vectors for records whose stored content hash still matches current text. Stale or missing ones are omitted. */
  async vectorsFor(records: readonly StartupRecord[], preloaded?: StoredVector[]): Promise<Map<string, number[]>> {
    const out = new Map<string, number[]>();
    if (!this.store || this.provider.dimensions === 0) return out;
    const stored = preloaded ?? (await this.store.listVectors(this.provider));
    const byId = new Map(stored.map((s) => [s.startupId, s]));
    for (const r of records) {
      const s = byId.get(r.id);
      if (s && s.contentHash === contentHash(embeddingText(r), this.provider)) out.set(r.id, s.vector);
    }
    return out;
  }
}
