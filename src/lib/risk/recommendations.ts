import { DEFAULT_RISK_CONFIG } from "./config.ts";
import type { RiskConfig } from "./config.ts";
import type { Mitigation, RiskAssessmentResult, RiskDimension } from "./types.ts";

export type RoadmapPhase = "NOW" | "NEXT" | "LATER";

export interface RoadmapItem extends Mitigation {
  phase: RoadmapPhase;
  /** weight * effectiveScore of the dimension. Used for ordering only. */
  impact: number;
}

/**
 * Builds an ordered mitigation roadmap from dimension mitigations. Priority 1 is NOW, 2 NEXT,
 * 3 LATER. Within a phase items are ordered by dimension weight * effective score, then text.
 * Duplicate texts are dropped. Every item comes from a deterministic rule, so origin is MEASURED.
 */
export function buildRoadmap(result: RiskAssessmentResult, cfg: RiskConfig = DEFAULT_RISK_CONFIG): RoadmapItem[] {
  const impact: Partial<Record<RiskDimension, number>> = {};
  for (const d of result.dimensions) impact[d.dimension] = (cfg.weights[d.dimension] ?? 0) * d.effectiveScore;
  const seen = new Set<string>();
  const items: RoadmapItem[] = [];
  for (const d of result.dimensions) {
    for (const m of d.mitigation) {
      const k = `${m.dimension}|${m.text}`;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push({ ...m, phase: m.priority === 1 ? "NOW" : m.priority === 2 ? "NEXT" : "LATER", impact: impact[m.dimension] ?? 0 });
    }
  }
  const order: Record<RoadmapPhase, number> = { NOW: 0, NEXT: 1, LATER: 2 };
  return items.sort((a, b) => order[a.phase] - order[b.phase] || b.impact - a.impact || a.text.localeCompare(b.text));
}
