/**
 * Retrieval for explanations. The context contains only the stored assessment (engine output),
 * its signals and evidence, historical patterns stored with it, and Feature 01 source records
 * passed in by the caller. No other lookup exists, so a model cannot be given foreign data.
 */
import type { StoredAssessment, StoredSignal } from "../services/risk-assessment-service.ts";
import type { EvidenceRef } from "../types.ts";
import { DIMENSION_LABELS, BAND_LABELS } from "../types.ts";
import { sanitizeUntrusted } from "./sanitize.ts";

export interface SourceView {
  id: string;
  url: string;
  title?: string | null;
  publisher?: string | null;
}

export interface ContextEvidence {
  /** Local id, valid for this explanation only. */
  id: string;
  text: string;
  kind: "MEASURED" | "USER_PROVIDED" | "AI_GENERATED" | "HISTORICAL";
  startupId?: string | null;
  sourceId?: string | null;
  sourceUrl?: string | null;
}

export interface ExplainContext {
  assessmentId: string;
  overallScore: number;
  band: string;
  confidence: number;
  completeness: number;
  evidenceQuality: number | null;
  disclaimer: string;
  dimensions: Array<{ dimension: string; label: string; score: number | null; effectiveScore: number; known: boolean; confidence: number; category: string | null; missingInputs: string[]; warnings: string[]; indicators: Array<{ label: string; points: number }> }>;
  signals: Array<{ id: string; dimension: string; severity: string; title: string; status: string }>;
  roadmap: Array<{ dimension: string; text: string; priority: number }>;
  history: { comparableCount: number; failedCount: number; limitations: string[]; patterns: Array<{ summary: string; evidenceIds: string[] }> } | null;
  evidence: ContextEvidence[];
  /** Every number that appears in the context. Used by the output check. */
  allowedNumbers: Set<string>;
  /** Engine scores a model may quote as scores. */
  engineScores: Set<string>;
}

const MAX_EVIDENCE = 60;

export function numberTokens(s: string): string[] {
  return (s.match(/\d+(?:\.\d+)?/g) ?? []).map(normNum);
}
export function normNum(n: string): string {
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : n;
}

export function buildContext(a: StoredAssessment, signals: readonly StoredSignal[], sources: readonly SourceView[] = [], roadmap: ReadonlyArray<{ dimension: string; text: string; priority: number }> = []): ExplainContext {
  const evidence: ContextEvidence[] = [];
  const add = (e: Omit<ContextEvidence, "id">): string | null => {
    if (evidence.length >= MAX_EVIDENCE) return null;
    const id = `E${evidence.length + 1}`;
    evidence.push({ id, ...e, text: sanitizeUntrusted(e.text, 300) });
    return id;
  };
  const fromRef = (r: EvidenceRef, kind: ContextEvidence["kind"]) =>
    add({ text: r.note, kind: r.startupId || r.sourceId ? "HISTORICAL" : kind, startupId: r.startupId ?? null, sourceId: r.sourceId ?? null, sourceUrl: r.sourceUrl ?? null });
  const res = a.result;
  for (const d of res.dimensions) for (const r of d.evidence) fromRef(r, "MEASURED");
  for (const s of signals) for (const r of s.evidence) fromRef(r, s.origin === "AI_GENERATED" ? "AI_GENERATED" : "MEASURED");
  const patterns: Array<{ summary: string; evidenceIds: string[] }> = [];
  for (const p of a.history?.patterns ?? []) {
    const ids = p.evidence.map((r) => fromRef(r, "HISTORICAL")).filter((x): x is string => x !== null);
    patterns.push({ summary: sanitizeUntrusted(p.summary, 300), evidenceIds: ids });
  }
  for (const s of sources) add({ text: [s.title, s.publisher, "stored source"].filter(Boolean).join(" | "), kind: "HISTORICAL", sourceId: s.id, sourceUrl: s.url });

  const ctx: ExplainContext = {
    assessmentId: a.id,
    overallScore: res.overallScore,
    band: BAND_LABELS[res.band],
    confidence: res.confidence,
    completeness: res.completeness,
    evidenceQuality: res.evidenceQuality,
    disclaimer: res.disclaimer,
    dimensions: res.dimensions.map((d) => ({
      dimension: d.dimension,
      label: DIMENSION_LABELS[d.dimension],
      score: d.score,
      effectiveScore: d.effectiveScore,
      known: d.known,
      confidence: d.confidence,
      category: d.category,
      missingInputs: d.missingInputs.map((m) => sanitizeUntrusted(m, 120)),
      warnings: d.warnings.map((m) => sanitizeUntrusted(m, 200)),
      indicators: d.indicators.filter((i) => i.code !== "BASE").map((i) => ({ label: sanitizeUntrusted(i.label, 160), points: Math.round(i.points * 10) / 10 })),
    })),
    signals: signals.map((s) => ({ id: s.id, dimension: s.dimension, severity: s.severity, title: sanitizeUntrusted(s.title, 200), status: s.status })),
    roadmap: roadmap.slice(0, 12).map((r) => ({ dimension: r.dimension, text: sanitizeUntrusted(r.text, 200), priority: r.priority })),
    history: a.history
      ? { comparableCount: a.history.comparableCount, failedCount: a.history.failedCount, limitations: a.history.limitations.map((l) => sanitizeUntrusted(l, 200)), patterns }
      : null,
    evidence,
    allowedNumbers: new Set<string>(),
    engineScores: new Set<string>(),
  };
  ctx.engineScores.add(normNum(String(res.overallScore)));
  for (const d of ctx.dimensions) {
    ctx.engineScores.add(normNum(String(d.effectiveScore)));
    if (d.score !== null) ctx.engineScores.add(normNum(String(d.score)));
  }
  // Identifiers (assessment, signal, evidence ids) are excluded: their digits are not facts.
  const all = JSON.stringify(ctx, (k, v) => (k === "id" || k === "assessmentId" || k === "evidenceIds" || v instanceof Set ? undefined : v));
  for (const n of numberTokens(all)) ctx.allowedNumbers.add(n);
  for (const n of [Math.round(res.confidence * 100), Math.round(res.completeness * 100)]) ctx.allowedNumbers.add(String(n));
  if (res.evidenceQuality !== null) ctx.allowedNumbers.add(String(Math.round(res.evidenceQuality * 100)));
  for (const n of ["0", "1", "100"]) ctx.allowedNumbers.add(n);
  return ctx;
}
