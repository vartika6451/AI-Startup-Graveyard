/**
 * Wraps an EmbeddingProvider with a shared concurrency cap and a usage callback.
 * When the cap is reached the call fails fast with EmbeddingError("busy"); the semantic leg
 * treats any provider error as "lexical only", so a burst degrades results instead of
 * queueing unbounded external calls. A per call timeout signal is merged with the caller's.
 */
import { EmbeddingError } from "./embedding.ts";
import type { EmbedOptions, EmbeddingProvider } from "./embedding.ts";

export class ConcurrencyGate {
  private active = 0;
  readonly max: number;

  constructor(max: number) {
    if (!Number.isInteger(max) || max < 1) throw new Error("max must be a positive integer");
    this.max = max;
  }

  tryAcquire(): boolean {
    if (this.active >= this.max) return false;
    this.active += 1;
    return true;
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
  }

  get inFlight(): number {
    return this.active;
  }
}

export interface GuardOptions {
  gate: ConcurrencyGate;
  timeoutMs?: number;
  /** Called once per real (non disabled) provider call, before it is made. Must not throw. */
  onCall?: () => void | Promise<void>;
}

export class GuardedProvider implements EmbeddingProvider {
  id: string;
  model: string;
  version: string;
  dimensions: number;
  reason?: string;
  private inner: EmbeddingProvider;
  private opts: GuardOptions;

  constructor(inner: EmbeddingProvider, opts: GuardOptions) {
    this.inner = inner;
    this.opts = opts;
    this.id = inner.id;
    this.model = inner.model;
    this.version = inner.version;
    this.dimensions = inner.dimensions;
    this.reason = (inner as { reason?: string }).reason;
  }

  async embed(texts: string[], opts: EmbedOptions = {}): Promise<number[][] | null> {
    // Disabled providers do no work and cost nothing: skip the gate and the accounting.
    if (this.inner.dimensions === 0) return this.inner.embed(texts, opts);
    if (!this.opts.gate.tryAcquire()) throw new EmbeddingError("busy");
    try {
      try {
        await this.opts.onCall?.();
      } catch {
        // Accounting must never break a request.
      }
      const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 10_000);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      return await this.inner.embed(texts, { ...opts, signal });
    } finally {
      this.opts.gate.release();
    }
  }
}
