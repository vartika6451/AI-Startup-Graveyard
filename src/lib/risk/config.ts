import { ServiceError } from "../intelligence/services/errors.ts";
import { DIMENSIONS } from "./types.ts";
import type { RiskDimension } from "./types.ts";

export const RISK_ALGORITHM_VERSION = "risk-v1";

export interface RiskThresholds {
  /** Inclusive upper bounds of each band. Anything above highMax is VERY_HIGH. */
  veryLowMax: number;
  lowMax: number;
  moderateMax: number;
  highMax: number;
}

export interface RiskConfig {
  version: string;
  weights: Record<RiskDimension, number>;
  thresholds: RiskThresholds;
  /** Score used for a dimension with no usable input. Never below 50. */
  unknownPrior: number;
}

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  version: RISK_ALGORITHM_VERSION,
  weights: {
    COMPETITION: 15,
    SIMILARITY: 15,
    BUSINESS_MODEL: 15,
    FUNDING: 15,
    EVIDENCE: 15,
    TIMING: 10,
    REGULATORY: 8,
    EXECUTION: 7,
  },
  thresholds: { veryLowMax: 20, lowMax: 40, moderateMax: 60, highMax: 80 },
  unknownPrior: 60,
};

const WEIGHT_TOTAL = 100;
const TOLERANCE = 0.01;

/** Returns a list of problems. Empty means valid. */
export function validateConfig(cfg: RiskConfig): string[] {
  const errors: string[] = [];
  if (typeof cfg.version !== "string" || cfg.version.trim() === "") errors.push("version must be a non-empty string");
  let sum = 0;
  for (const d of DIMENSIONS) {
    const w = cfg.weights?.[d];
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) errors.push(`weight ${d} must be a finite number >= 0`);
    else sum += w;
  }
  for (const k of Object.keys(cfg.weights ?? {})) {
    if (!(DIMENSIONS as readonly string[]).includes(k)) errors.push(`unknown weight dimension ${k}`);
  }
  if (errors.length === 0 && Math.abs(sum - WEIGHT_TOTAL) > TOLERANCE) errors.push(`weights must sum to ${WEIGHT_TOTAL}, got ${sum}`);
  const t = cfg.thresholds;
  if (!t) errors.push("thresholds missing");
  else {
    const seq = [t.veryLowMax, t.lowMax, t.moderateMax, t.highMax];
    if (!seq.every((n) => typeof n === "number" && Number.isFinite(n))) errors.push("thresholds must be finite numbers");
    else if (seq[0] < 0 || seq[3] >= 100 || !(seq[0] < seq[1] && seq[1] < seq[2] && seq[2] < seq[3])) {
      errors.push("thresholds must be strictly ascending within 0 to 100");
    }
  }
  if (typeof cfg.unknownPrior !== "number" || !Number.isFinite(cfg.unknownPrior) || cfg.unknownPrior < 50 || cfg.unknownPrior > 100) {
    errors.push("unknownPrior must be between 50 and 100");
  }
  return errors;
}

/** Server-side config resolution. Throws INVALID on a bad configuration. */
export function resolveConfig(over: Partial<RiskConfig> = {}): RiskConfig {
  const cfg: RiskConfig = {
    version: over.version ?? DEFAULT_RISK_CONFIG.version,
    weights: { ...DEFAULT_RISK_CONFIG.weights, ...(over.weights ?? {}) },
    thresholds: { ...DEFAULT_RISK_CONFIG.thresholds, ...(over.thresholds ?? {}) },
    unknownPrior: over.unknownPrior ?? DEFAULT_RISK_CONFIG.unknownPrior,
  };
  const errors = validateConfig(cfg);
  if (errors.length > 0) throw new ServiceError("INVALID", `invalid risk configuration: ${errors.join("; ")}`);
  return cfg;
}
