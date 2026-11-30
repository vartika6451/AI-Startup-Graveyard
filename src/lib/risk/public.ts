/**
 * Explicit public projections of stored rows. Owner ids and input hashes are never returned.
 */
import type { RoadmapItem } from "./recommendations.ts";
import type { StoredAssessment, StoredScenario, StoredSignal } from "./services/risk-assessment-service.ts";
import { RISK_DISCLAIMER } from "./types.ts";

export function publicAssessment(a: StoredAssessment, roadmap?: readonly RoadmapItem[]): Record<string, unknown> {
  return {
    id: a.id,
    startupId: a.startupId ?? null,
    ideaName: a.ideaName,
    algorithmVersion: a.algorithmVersion,
    configVersion: a.configVersion,
    createdAt: a.createdAt,
    result: a.result,
    history: a.history,
    ...(roadmap ? { roadmap } : {}),
    disclaimer: RISK_DISCLAIMER,
  };
}

export function publicAssessmentSummary(a: StoredAssessment): Record<string, unknown> {
  return {
    id: a.id,
    startupId: a.startupId ?? null,
    ideaName: a.ideaName,
    algorithmVersion: a.algorithmVersion,
    overallScore: a.result.overallScore,
    band: a.result.band,
    confidence: a.result.confidence,
    completeness: a.result.completeness,
    createdAt: a.createdAt,
  };
}

export function publicSignal(s: StoredSignal): Record<string, unknown> {
  return {
    id: s.id,
    assessmentId: s.assessmentId,
    dimension: s.dimension,
    code: s.code,
    severity: s.severity,
    origin: s.origin,
    title: s.title,
    status: s.status,
    evidence: s.evidence,
    detectedAt: s.createdAt,
  };
}

export function publicScenario(s: StoredScenario): Record<string, unknown> {
  return { id: s.id, assessmentId: s.assessmentId, spec: s.spec, result: s.result, createdAt: s.createdAt };
}
