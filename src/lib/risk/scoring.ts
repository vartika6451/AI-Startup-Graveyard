import { ServiceError } from "../intelligence/services/errors.ts";
import { RISK_ALGORITHM_VERSION, resolveConfig } from "./config.ts";
import type { RiskConfig, RiskThresholds } from "./config.ts";
import { SCORERS } from "./dimensions/index.ts";
import { clamp, evidenceQuality, round, validateRiskInput } from "./input.ts";
import type { RiskInput } from "./input.ts";
import { DIMENSIONS, RISK_DISCLAIMER } from "./types.ts";
import type { DimensionResult, RiskAssessmentResult, RiskBand } from "./types.ts";

/** Band by inclusive upper bounds: 0-20 VERY_LOW, 21-40 LOW, 41-60 MODERATE, 61-80 HIGH, 81-100 CRITICAL by default. */
export function bandFor(score: number, t: RiskThresholds): RiskBand {
  if (score <= t.veryLowMax) return "VERY_LOW";
  if (score <= t.lowMax) return "LOW";
  if (score <= t.moderateMax) return "MODERATE";
  if (score <= t.highMax) return "HIGH";
  return "CRITICAL";
}

export function scoreDimensions(input: RiskInput, cfg: RiskConfig): DimensionResult[] {
  return DIMENSIONS.map((d) => {
    const r = SCORERS[d](input, cfg.unknownPrior);
    return { ...r, category: r.score === null ? null : bandFor(r.score, cfg.thresholds) };
  });
}

/**
 * overall = sum(weight_i * effectiveScore_i) / sum(weight_i). Unknown dimensions use the
 * neutral-high prior at full weight, so missing data cannot lower the score.
 * completeness = weight share of known dimensions.
 * confidence = completeness * weighted mean confidence of the known dimensions * evidence factor,
 * where evidence factor = 0.6 + 0.4 * evidenceQuality (0.6 when evidence quality is not provided).
 * Evidence quality is not a risk dimension. It never changes the score, only the confidence.
 */
export function combine(dims: DimensionResult[], cfg: RiskConfig, evidenceQ: number | null = null): RiskAssessmentResult {
  let wSum = 0;
  let weighted = 0;
  let knownW = 0;
  let confW = 0;
  for (const d of dims) {
    const w = cfg.weights[d.dimension];
    wSum += w;
    weighted += w * d.effectiveScore;
    if (d.known) {
      knownW += w;
      confW += w * d.confidence;
    }
  }
  const overall = wSum > 0 ? round(clamp(weighted / wSum), 1) : 0;
  const completeness = wSum > 0 ? round(knownW / wSum, 3) : 0;
  const factor = 0.6 + 0.4 * (evidenceQ ?? 0);
  const confidence = knownW > 0 ? round(completeness * (confW / knownW) * factor, 3) : 0;
  return {
    algorithmVersion: RISK_ALGORITHM_VERSION,
    configVersion: cfg.version,
    overallScore: overall,
    band: bandFor(overall, cfg.thresholds),
    confidence,
    completeness,
    evidenceQuality: evidenceQ,
    dimensions: dims,
    unknownDimensions: dims.filter((d) => !d.known).map((d) => d.dimension),
    disclaimer: RISK_DISCLAIMER,
  };
}

/** Pure scoring of an already validated input. */
export function scoreInput(input: RiskInput, config: RiskConfig = resolveConfig()): RiskAssessmentResult {
  return combine(scoreDimensions(input, config), config, evidenceQuality(input));
}

/** Validates untrusted input, then scores it. Throws ServiceError INVALID on bad input. */
export function assessRisk(raw: unknown, config: RiskConfig = resolveConfig()): { input: RiskInput; result: RiskAssessmentResult } {
  const v = validateRiskInput(raw);
  if (!v.ok) throw new ServiceError("INVALID", v.errors.join("; "));
  return { input: v.input, result: scoreInput(v.input, config) };
}
