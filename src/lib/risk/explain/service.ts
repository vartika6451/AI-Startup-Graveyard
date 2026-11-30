/**
 * Explanation service. Scores in the response always come from the stored engine result.
 * A model, when enabled, only contributes cited claims that pass checkClaims. Any provider
 * failure, malformed output or empty survivor set falls back to the deterministic template.
 */
import type { StoredAssessment, StoredSignal } from "../services/risk-assessment-service.ts";
import { checkClaims, parseClaims } from "./citations.ts";
import { buildContext } from "./context.ts";
import type { ContextEvidence, SourceView } from "./context.ts";
import { buildPrompt } from "./prompt.ts";
import type { LlmProvider } from "./provider.ts";
import { resolveQuestion } from "./questions.ts";
import type { QuestionId } from "./questions.ts";
import { sanitizeUntrusted } from "./sanitize.ts";
import { templateStatements } from "./template.ts";
import type { Statement } from "./template.ts";

export interface Explanation {
  assessmentId: string;
  question: { id: QuestionId; text: string };
  /** TEMPLATE is deterministic text. LLM means a model wrote the claims that passed the checks. */
  mode: "TEMPLATE" | "LLM";
  fallbackReason: string | null;
  /** Always copied from the stored engine result. */
  engine: { overallScore: number; band: string; confidence: number; completeness: number };
  statements: Statement[];
  evidence: ContextEvidence[];
  droppedClaims: number;
  labels: { GENERATED: string; HISTORICAL_FACT: string };
  disclaimer: string;
}

export const LABEL_HELP = {
  GENERATED: "Text written by a template or a language model from the stored assessment. Not a fact about the world.",
  HISTORICAL_FACT: "A statement taken from stored sources about a past startup. Similarity to your idea is not causation.",
} as const;

export class ExplanationService {
  private llm: LlmProvider;

  constructor(llm: LlmProvider) {
    this.llm = llm;
  }

  async explain(
    a: StoredAssessment,
    signals: readonly StoredSignal[],
    rawQuestion: { question: string; text?: string },
    opts: { sources?: readonly SourceView[]; roadmap?: ReadonlyArray<{ dimension: string; text: string; priority: number }>; signal?: AbortSignal } = {},
  ): Promise<Explanation> {
    const q = resolveQuestion(rawQuestion);
    const ctx = buildContext(a, signals, opts.sources ?? [], opts.roadmap ?? []);
    let mode: Explanation["mode"] = "TEMPLATE";
    let fallbackReason: string | null = this.llm.enabled ? null : (this.llm.reason ?? "LLM disabled");
    let statements: Statement[] = [];
    let dropped = 0;
    if (this.llm.enabled) {
      try {
        const out = await this.llm.complete(buildPrompt(ctx, q), { signal: opts.signal });
        const checked = checkClaims(parseClaims(out.text), ctx);
        dropped = checked.dropped;
        if (checked.claims.length > 0) {
          mode = "LLM";
          statements = checked.claims.map((c) => ({
            text: c.text,
            label: c.evidenceIds.every((id) => ctx.evidence.find((e) => e.id === id)?.kind === "HISTORICAL") ? "HISTORICAL_FACT" : "GENERATED",
            evidenceIds: c.evidenceIds,
          }));
        } else {
          fallbackReason = "no model claim passed the citation check";
        }
      } catch {
        fallbackReason = "model call failed or was busy";
      }
    }
    if (mode === "TEMPLATE") statements = templateStatements(ctx, q.id);
    // A model never gets to label its own text as a historical fact: only template statements
    // built from stored patterns, or claims citing only HISTORICAL stored evidence, carry it.
    return {
      assessmentId: a.id,
      question: { id: q.id, text: q.id === "FREE_TEXT" ? sanitizeUntrusted(q.text, 500) : q.text },
      mode,
      fallbackReason,
      engine: { overallScore: ctx.overallScore, band: ctx.band, confidence: ctx.confidence, completeness: ctx.completeness },
      statements,
      evidence: ctx.evidence,
      droppedClaims: dropped,
      labels: { ...LABEL_HELP },
      disclaimer: ctx.disclaimer,
    };
  }
}
