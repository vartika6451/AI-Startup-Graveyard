/**
 * LLM provider interface. Disabled by default. The optional HTTP provider talks to an OpenAI
 * compatible chat completions endpoint taken from server env only (never from a request),
 * checked with checkPublicHttpsUrl and an optional host allowlist, with a timeout, a response
 * size cap and redirects refused. The API key is never logged or put in error messages.
 *
 * Env: RISK_LLM_PROVIDER (none | openai-compatible), RISK_LLM_BASE_URL, RISK_LLM_API_KEY,
 * RISK_LLM_MODEL, RISK_LLM_ALLOWED_HOSTS, RISK_LLM_TIMEOUT_MS. All are read through src/lib/env.ts
 * by the composition root. RISK_LLM_MAX_CONCURRENT (default 2, 1 to 8) sizes the gate there.
 * Enabling it sends the engine output (scores, indicators, signals), the stored evidence notes and
 * sources of a linked startup, and the user's question (free text up to 500 characters) to the
 * configured third party. The idea name and idea text are not sent. The URL check is by hostname
 * only: a public DNS name that resolves to a private address is not detected, so use
 * RISK_LLM_ALLOWED_HOSTS and an operator-controlled endpoint.
 */
import { ConcurrencyGate } from "../../intelligence/guarded-provider.ts";
import { checkPublicHttpsUrl } from "../../intelligence/url-safety.ts";

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

export interface LlmRequest {
  system: string;
  user: string;
}
export interface LlmCompletion {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
}

export interface LlmProvider {
  id: string;
  model: string;
  /** False means no call is ever made and the template explanation is used. */
  enabled: boolean;
  reason?: string;
  complete(req: LlmRequest, opts?: { signal?: AbortSignal }): Promise<LlmCompletion>;
}

export class DisabledLlmProvider implements LlmProvider {
  id = "none";
  model = "";
  enabled = false;
  reason: string;
  constructor(reason = "LLM provider not configured") {
    this.reason = reason;
  }
  async complete(): Promise<LlmCompletion> {
    throw new LlmError("llm disabled");
  }
}

const MAX_RESPONSE_BYTES = 64 * 1024;
const MAX_OUTPUT_TOKENS = 700;

export interface HttpLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  allowedHosts?: string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class HttpLlmProvider implements LlmProvider {
  id = "openai-compatible";
  model: string;
  enabled = true;
  private url: string;
  private key: string;
  private timeoutMs: number;
  private fetchImpl: typeof fetch;

  constructor(cfg: HttpLlmConfig) {
    const check = checkPublicHttpsUrl(cfg.baseUrl);
    if (!check.ok) throw new LlmError(`invalid RISK_LLM_BASE_URL: ${check.reason}`);
    const allowed = (cfg.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter((h) => h !== "");
    if (allowed.length > 0 && !allowed.includes(check.url.hostname.toLowerCase())) throw new LlmError("RISK_LLM_BASE_URL host is not in RISK_LLM_ALLOWED_HOSTS");
    if (check.url.search !== "" || check.url.hash !== "") throw new LlmError("invalid RISK_LLM_BASE_URL: query and fragment are not allowed");
    if (cfg.apiKey.trim() === "") throw new LlmError("RISK_LLM_API_KEY is required");
    if (cfg.model.trim() === "") throw new LlmError("RISK_LLM_MODEL is required");
    this.url = `${check.url.toString().replace(/\/+$/, "")}/chat/completions`;
    this.key = cfg.apiKey;
    this.model = cfg.model;
    this.timeoutMs = Math.min(60_000, Math.max(1000, cfg.timeoutMs ?? 15_000));
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  async complete(req: LlmRequest, opts: { signal?: AbortSignal } = {}): Promise<LlmCompletion> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await this.fetchImpl(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.key}` },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          max_tokens: MAX_OUTPUT_TOKENS,
          messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
        }),
        signal,
        redirect: "error",
      });
    } catch {
      // The underlying error can embed the URL or headers, so it is not forwarded.
      throw new LlmError(signal.aborted ? "llm request timed out or was aborted" : "llm request failed");
    }
    if (!res.ok) throw new LlmError(`llm provider returned status ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) throw new LlmError("llm response too large");
    let body: { choices?: Array<{ message?: { content?: unknown } }>; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
    try {
      body = JSON.parse(text);
    } catch {
      throw new LlmError("llm response was not JSON");
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new LlmError("llm response had no content");
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : undefined);
    return { text: content, promptTokens: n(body.usage?.prompt_tokens), completionTokens: n(body.usage?.completion_tokens) };
  }
}

export function llmProviderFromEnv(env: Record<string, string | undefined>, fetchImpl?: typeof fetch): LlmProvider {
  const kind = (env.RISK_LLM_PROVIDER ?? "none").trim().toLowerCase();
  if (kind === "none" || kind === "") return new DisabledLlmProvider();
  if (kind !== "openai-compatible") return new DisabledLlmProvider("unknown RISK_LLM_PROVIDER");
  try {
    return new HttpLlmProvider({
      baseUrl: env.RISK_LLM_BASE_URL ?? "",
      apiKey: env.RISK_LLM_API_KEY ?? "",
      model: env.RISK_LLM_MODEL ?? "",
      allowedHosts: (env.RISK_LLM_ALLOWED_HOSTS ?? "").split(","),
      timeoutMs: env.RISK_LLM_TIMEOUT_MS ? Number(env.RISK_LLM_TIMEOUT_MS) : undefined,
      fetchImpl,
    });
  } catch (e) {
    return new DisabledLlmProvider(e instanceof LlmError ? e.message : "invalid LLM config");
  }
}

export interface LlmGuardOptions {
  gate: ConcurrencyGate;
  timeoutMs?: number;
  /** Called once per real provider call, with the completed usage. Must not throw. */
  onCall?: (usage: { provider: string; model: string; promptTokens?: number; completionTokens?: number }) => void | Promise<void>;
}

/** Concurrency gate, timeout and usage accounting around a provider. Fails fast with "busy". */
export class GuardedLlmProvider implements LlmProvider {
  id: string;
  model: string;
  enabled: boolean;
  reason?: string;
  private inner: LlmProvider;
  private opts: LlmGuardOptions;

  constructor(inner: LlmProvider, opts: LlmGuardOptions) {
    this.inner = inner;
    this.opts = opts;
    this.id = inner.id;
    this.model = inner.model;
    this.enabled = inner.enabled;
    this.reason = inner.reason;
  }

  async complete(req: LlmRequest, opts: { signal?: AbortSignal } = {}): Promise<LlmCompletion> {
    if (!this.inner.enabled) return this.inner.complete(req, opts);
    if (!this.opts.gate.tryAcquire()) throw new LlmError("busy");
    try {
      const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 20_000);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      let out: LlmCompletion;
      try {
        out = await this.inner.complete(req, { signal });
      } finally {
        // One AIUsage row per real call, including failed ones (they may still be billed).
        try {
          await this.opts.onCall?.({ provider: this.inner.id, model: this.inner.model });
        } catch {
          // Accounting must never break a request.
        }
      }
      return out;
    } finally {
      this.opts.gate.release();
    }
  }
}
