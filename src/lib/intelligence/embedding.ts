/**
 * Embedding providers. The semantic leg of matching is optional: with provider "none" (the
 * default) matching degrades to lexical scoring and reports that it did.
 *
 * Configuration comes only from server environment variables, never from a request:
 *   EMBEDDING_PROVIDER      none | local | openai   (default none)
 *   EMBEDDING_BASE_URL      https base URL of an OpenAI compatible API (openai only)
 *   EMBEDDING_ALLOWED_HOSTS optional comma separated host allowlist for the base URL
 *   EMBEDDING_API_KEY       bearer key (openai only). Never logged, never in error messages.
 *   EMBEDDING_MODEL         model name (openai only)
 *   EMBEDDING_DIMENSIONS    expected vector size (openai only)
 *   EMBEDDING_TIMEOUT_MS    request timeout, default 8000
 *
 * Sending text to an external provider shares user text with a third party. It is off by
 * default. Callers must record usage in AIUsage (not done in this module).
 */
import { createHash } from "node:crypto";
import { checkPublicHttpsUrl } from "./url-safety.ts";

export interface EmbedOptions {
  signal?: AbortSignal;
}

export interface EmbeddingProvider {
  id: string;
  model: string;
  version: string;
  dimensions: number;
  /** Returns one vector per text, or null when the provider is disabled. Throws EmbeddingError on failure. */
  embed(texts: string[], opts?: EmbedOptions): Promise<number[][] | null>;
}

export class EmbeddingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbeddingError";
  }
}

export class DisabledProvider implements EmbeddingProvider {
  id = "none";
  model = "none";
  version = "0";
  dimensions = 0;
  reason: string;

  constructor(reason = "embedding provider disabled") {
    this.reason = reason;
  }

  embed(): Promise<null> {
    return Promise.resolve(null);
  }
}

function fnv1a(s: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic feature hashing of word unigrams and bigrams into a fixed size, signed,
 * L2 normalised vector. This is a lexical signal in vector form. It does NOT capture
 * meaning (synonyms get no credit). It exists for offline use and tests only.
 */
export class LocalHashingProvider implements EmbeddingProvider {
  id = "local";
  model = "feature-hashing";
  version = "1";
  dimensions: number;

  constructor(dimensions = 256) {
    if (!Number.isInteger(dimensions) || dimensions < 8 || dimensions > 4096) {
      throw new EmbeddingError("dimensions must be an integer between 8 and 4096");
    }
    this.dimensions = dimensions;
  }

  embed(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((t) => this.vectorize(t)));
  }

  private vectorize(text: string): number[] {
    const v = new Array<number>(this.dimensions).fill(0);
    const words = text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
    const feats: string[] = [...words];
    for (let i = 0; i + 1 < words.length; i++) feats.push(`${words[i]}_${words[i + 1]}`);
    for (const f of feats) {
      const idx = fnv1a(f, 0) % this.dimensions;
      const sign = (fnv1a(f, 0x9e3779b9) & 1) === 0 ? 1 : -1;
      v[idx] += sign;
    }
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm);
    return norm === 0 ? v : v.map((x) => x / norm);
  }
}

export interface OpenAICompatibleConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions: number;
  allowedHosts?: string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const MAX_BATCH = 64;
const MAX_TEXT_CHARS = 8000;

export class OpenAICompatibleProvider implements EmbeddingProvider {
  id = "openai";
  model: string;
  version = "1";
  dimensions: number;
  private endpoint: string;
  private apiKey: string;
  private timeoutMs: number;
  private fetchImpl: typeof fetch;

  constructor(cfg: OpenAICompatibleConfig) {
    const check = checkPublicHttpsUrl(cfg.baseUrl);
    if (!check.ok) throw new EmbeddingError(`invalid EMBEDDING_BASE_URL: ${check.reason}`);
    const allowed = (cfg.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter((h) => h !== "");
    if (allowed.length > 0 && !allowed.includes(check.url.hostname.toLowerCase())) {
      throw new EmbeddingError("EMBEDDING_BASE_URL host is not in EMBEDDING_ALLOWED_HOSTS");
    }
    if (check.url.search !== "" || check.url.hash !== "") {
      throw new EmbeddingError("invalid EMBEDDING_BASE_URL: query and fragment are not allowed");
    }
    if (cfg.apiKey.trim() === "") throw new EmbeddingError("EMBEDDING_API_KEY is required");
    if (cfg.model.trim() === "") throw new EmbeddingError("EMBEDDING_MODEL is required");
    if (!Number.isInteger(cfg.dimensions) || cfg.dimensions < 1 || cfg.dimensions > 8192) {
      throw new EmbeddingError("EMBEDDING_DIMENSIONS must be an integer between 1 and 8192");
    }
    this.endpoint = `${check.url.origin}${check.url.pathname.replace(/\/+$/, "")}/embeddings`;
    this.apiKey = cfg.apiKey;
    this.model = cfg.model;
    this.dimensions = cfg.dimensions;
    this.timeoutMs = cfg.timeoutMs ?? 8000;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  async embed(texts: string[], opts: EmbedOptions = {}): Promise<number[][]> {
    if (texts.length === 0) return [];
    if (texts.length > MAX_BATCH) throw new EmbeddingError("too many texts in one embedding request");
    const input = texts.map((t) => (t.length > MAX_TEXT_CHARS ? t.slice(0, MAX_TEXT_CHARS) : t));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener("abort", onAbort, { once: true });
    }
    let body: unknown;
    try {
      let res: Response;
      try {
        res = await this.fetchImpl(this.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify({ model: this.model, input, dimensions: this.dimensions }),
          signal: controller.signal,
          redirect: "error",
        });
      } catch {
        // The underlying error can embed the URL or headers, so it is not forwarded.
        throw new EmbeddingError(controller.signal.aborted ? "embedding request timed out or was aborted" : "embedding request failed");
      }
      if (!res.ok) throw new EmbeddingError(`embedding provider returned status ${res.status}`);
      try {
        body = await res.json();
      } catch {
        throw new EmbeddingError("embedding response was not valid JSON");
      }
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
    return this.validate(body, texts.length);
  }

  private validate(body: unknown, expected: number): number[][] {
    const data = (body as { data?: unknown } | null)?.data;
    if (!Array.isArray(data) || data.length !== expected) {
      throw new EmbeddingError("embedding response has the wrong number of vectors");
    }
    const out: number[][] = new Array<number[]>(expected);
    for (let i = 0; i < data.length; i++) {
      const item = data[i] as { embedding?: unknown; index?: unknown } | null;
      const vec = item?.embedding;
      if (!Array.isArray(vec) || vec.length !== this.dimensions) {
        throw new EmbeddingError("embedding response has unexpected dimensions");
      }
      for (const x of vec) {
        if (typeof x !== "number" || !Number.isFinite(x)) throw new EmbeddingError("embedding response contains a non-finite value");
      }
      const idx = typeof item?.index === "number" ? item.index : i;
      if (!Number.isInteger(idx) || idx < 0 || idx >= expected || out[idx] !== undefined) {
        throw new EmbeddingError("embedding response has invalid indexes");
      }
      out[idx] = vec as number[];
    }
    return out;
  }
}

export type EnvLike = Record<string, string | undefined>;

/**
 * Builds the provider from server env. A misconfigured "openai" provider does not throw: it
 * returns a DisabledProvider whose `reason` says why, so matching degrades to lexical.
 */
export function getEmbeddingProvider(env: EnvLike, fetchImpl?: typeof fetch): EmbeddingProvider {
  const kind = (env.EMBEDDING_PROVIDER ?? "none").trim().toLowerCase();
  if (kind === "none" || kind === "") return new DisabledProvider();
  if (kind === "local") {
    const dims = env.EMBEDDING_DIMENSIONS ? Number(env.EMBEDDING_DIMENSIONS) : 256;
    try {
      return new LocalHashingProvider(dims);
    } catch (e) {
      return new DisabledProvider(e instanceof EmbeddingError ? e.message : "invalid local embedding config");
    }
  }
  if (kind === "openai") {
    try {
      return new OpenAICompatibleProvider({
        baseUrl: env.EMBEDDING_BASE_URL ?? "",
        apiKey: env.EMBEDDING_API_KEY ?? "",
        model: env.EMBEDDING_MODEL ?? "",
        dimensions: Number(env.EMBEDDING_DIMENSIONS ?? ""),
        allowedHosts: (env.EMBEDDING_ALLOWED_HOSTS ?? "").split(","),
        timeoutMs: env.EMBEDDING_TIMEOUT_MS ? Number(env.EMBEDDING_TIMEOUT_MS) : undefined,
        fetchImpl,
      });
    } catch (e) {
      return new DisabledProvider(e instanceof EmbeddingError ? e.message : "invalid embedding config");
    }
  }
  return new DisabledProvider(`unknown EMBEDDING_PROVIDER "${kind.slice(0, 20)}"`);
}

/** Cosine similarity in [-1, 1]. Returns 0 for empty, mismatched or zero vectors. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  const c = dot / (Math.sqrt(na) * Math.sqrt(nb));
  return Math.max(-1, Math.min(1, c));
}

/** Hash of the exact text plus provider identity, to detect stale or already computed vectors. */
export function contentHash(text: string, provider: Pick<EmbeddingProvider, "id" | "model" | "version">): string {
  return createHash("sha256").update(`${provider.id}\n${provider.model}\n${provider.version}\n${text}`).digest("hex");
}
