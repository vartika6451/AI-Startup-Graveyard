import { createHash } from "node:crypto";
import { ServiceError } from "../intelligence/services/errors.ts";
import { checkPublicHttpsUrl } from "../intelligence/url-safety.ts";
import type { EvidenceRef, Origin, RiskAssessmentResult, RiskDimension } from "./types.ts";
import { DIMENSIONS } from "./types.ts";

export const SIGNAL_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type SignalSeverity = (typeof SIGNAL_SEVERITIES)[number];
export const SIGNAL_STATUSES = ["NEW", "ACKNOWLEDGED", "INVESTIGATING", "RESOLVED", "DISMISSED"] as const;
export type SignalStatus = (typeof SIGNAL_STATUSES)[number];

/** Allowed status transitions. RESOLVED and DISMISSED are terminal. */
export const SIGNAL_TRANSITIONS: Record<SignalStatus, readonly SignalStatus[]> = {
  NEW: ["ACKNOWLEDGED", "INVESTIGATING", "DISMISSED"],
  ACKNOWLEDGED: ["INVESTIGATING", "RESOLVED", "DISMISSED"],
  INVESTIGATING: ["RESOLVED", "DISMISSED"],
  RESOLVED: [],
  DISMISSED: [],
};

export function canTransition(from: SignalStatus, to: SignalStatus): boolean {
  return SIGNAL_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: SignalStatus, to: SignalStatus): void {
  if (!(SIGNAL_STATUSES as readonly string[]).includes(to)) throw new ServiceError("INVALID", `unknown signal status ${String(to)}`);
  if (!canTransition(from, to)) throw new ServiceError("INVALID", `illegal signal transition ${from} -> ${to}`);
}

export function isOpen(s: SignalStatus): boolean {
  return s === "NEW" || s === "ACKNOWLEDGED" || s === "INVESTIGATING";
}

export interface SignalDraft {
  dedupeKey: string;
  dimension: RiskDimension;
  code: string;
  severity: SignalSeverity;
  origin: Origin;
  title: string;
  evidence: EvidenceRef[];
  status: SignalStatus;
}

/** Stable key for an idea: hash of normalised name and text. Not reversible. */
export function ideaKey(ideaName: string, ideaText: string): string {
  const norm = `${ideaName}\n${ideaText}`.toLowerCase().replace(/\s+/g, " ").trim();
  return createHash("sha256").update(norm).digest("hex").slice(0, 32);
}

export function severityFor(effectiveScore: number): SignalSeverity {
  if (effectiveScore >= 81) return "CRITICAL";
  if (effectiveScore >= 61) return "HIGH";
  if (effectiveScore >= 41) return "MEDIUM";
  return "LOW";
}

export function dedupeKeyFor(key: string, dimension: RiskDimension, code: string): string {
  return `${key}|${dimension}|${code}`;
}

/** Indicators adding at least this many points become signals. */
export const SIGNAL_MIN_POINTS = 15;

/**
 * Derives signals from an assessment. One signal per indicator with >= 15 points, plus one
 * INSUFFICIENT_DATA signal per unknown dimension. Evidence notes come from the dimension.
 * No signal is invented: each cites the indicator or missing inputs that caused it.
 */
export function detectSignals(result: RiskAssessmentResult, key: string): SignalDraft[] {
  const out: SignalDraft[] = [];
  for (const d of result.dimensions) {
    if (!d.known) {
      out.push({
        dedupeKey: dedupeKeyFor(key, d.dimension, "INSUFFICIENT_DATA"),
        dimension: d.dimension,
        code: "INSUFFICIENT_DATA",
        severity: "MEDIUM",
        origin: "MEASURED",
        title: `${d.dimension} cannot be scored`,
        evidence: [{ note: `Missing inputs: ${d.missingInputs.join(", ")}` }],
        status: "NEW",
      });
      continue;
    }
    for (const i of d.indicators) {
      if (i.points < SIGNAL_MIN_POINTS || i.code === "BASE" || i.code === "UNKNOWN_INPUT") continue;
      out.push({
        dedupeKey: dedupeKeyFor(key, d.dimension, i.code),
        dimension: d.dimension,
        code: i.code,
        severity: severityFor(d.effectiveScore),
        origin: i.origin,
        title: i.label,
        evidence: [{ note: `${i.label} (+${Math.round(i.points * 10) / 10} points)` }, ...d.evidence],
        status: "NEW",
      });
    }
  }
  return out;
}

/** Drops drafts whose dedupeKey is already present in `existingOpenKeys`, and duplicates within the list. */
export function dedupeSignals(drafts: readonly SignalDraft[], existingOpenKeys: ReadonlySet<string>): SignalDraft[] {
  const seen = new Set(existingOpenKeys);
  const out: SignalDraft[] = [];
  for (const d of drafts) {
    if (seen.has(d.dedupeKey)) continue;
    seen.add(d.dedupeKey);
    out.push(d);
  }
  return out;
}

export interface ManualSignalInput {
  ideaKey: string;
  dimension: RiskDimension;
  code: string;
  severity: SignalSeverity;
  title: string;
  evidence?: Array<{ note: string; sourceUrl?: string | null; startupId?: string | null; sourceId?: string | null }>;
}

/** Validates and builds a user-submitted signal. Source URLs must be public https and are never fetched. */
export function buildManualSignal(i: ManualSignalInput): SignalDraft {
  if (!(DIMENSIONS as readonly string[]).includes(i.dimension)) throw new ServiceError("INVALID", "unknown dimension");
  if (!(SIGNAL_SEVERITIES as readonly string[]).includes(i.severity)) throw new ServiceError("INVALID", "unknown severity");
  if (!/^[A-Z0-9_]{1,60}$/.test(i.code)) throw new ServiceError("INVALID", "code must be 1 to 60 chars of A-Z, 0-9, underscore");
  if (typeof i.title !== "string" || i.title.trim() === "" || i.title.length > 300) throw new ServiceError("INVALID", "title must be 1 to 300 characters");
  const evidence: EvidenceRef[] = [];
  for (const e of i.evidence ?? []) {
    if (typeof e.note !== "string" || e.note.length > 1000) throw new ServiceError("INVALID", "evidence note must be a string up to 1000 characters");
    let sourceUrl: string | null = null;
    if (e.sourceUrl !== undefined && e.sourceUrl !== null) {
      const c = checkPublicHttpsUrl(e.sourceUrl);
      if (!c.ok) throw new ServiceError("INVALID", `evidence source url rejected: ${c.reason}`);
      sourceUrl = c.url.toString();
    }
    evidence.push({ note: e.note, sourceUrl, startupId: e.startupId ?? null, sourceId: e.sourceId ?? null });
  }
  return {
    dedupeKey: dedupeKeyFor(i.ideaKey, i.dimension, i.code),
    dimension: i.dimension,
    code: i.code,
    severity: i.severity,
    origin: "MEASURED",
    title: i.title.trim(),
    evidence,
    status: "NEW",
  };
}
