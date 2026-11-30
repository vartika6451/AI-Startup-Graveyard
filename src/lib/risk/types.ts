/**
 * Shared types for the predictive risk engine. Pure TypeScript, no Prisma, no enums (node
 * strip-types cannot run them). The score is a heuristic risk index, not a probability.
 */

export const DIMENSIONS = [
  "COMPETITION",
  "SIMILARITY",
  "BUSINESS_MODEL",
  "FUNDING",
  "EVIDENCE",
  "TIMING",
  "REGULATORY",
  "EXECUTION",
] as const;
export type RiskDimension = (typeof DIMENSIONS)[number];

export const DATA_SOURCES = ["MEASURED", "USER_PROVIDED", "AI_GENERATED", "HISTORICAL"] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

export const BANDS = ["VERY_LOW", "LOW", "MODERATE", "HIGH", "VERY_HIGH"] as const;
export type RiskBand = (typeof BANDS)[number];

/** Origin label carried by every indicator, signal and recommendation. */
export type Origin = "MEASURED" | "INFERRED" | "AI_GENERATED";

export interface Indicator {
  code: string;
  label: string;
  /** Points added to the dimension score. */
  points: number;
  origin: Origin;
}

export interface EvidenceRef {
  note: string;
  startupId?: string | null;
  sourceId?: string | null;
  sourceUrl?: string | null;
}

export interface Mitigation {
  dimension: RiskDimension;
  text: string;
  priority: 1 | 2 | 3;
  origin: Origin;
}

export interface DimensionResult {
  dimension: RiskDimension;
  /** null means insufficient data. Never a made-up number. */
  score: number | null;
  status: "SCORED" | "INSUFFICIENT_DATA";
  /** What the overall calculation used. Equals score when scored, the neutral-high prior otherwise. */
  effectiveScore: number;
  known: boolean;
  /** 0 to 1. */
  confidence: number;
  indicators: Indicator[];
  evidence: EvidenceRef[];
  warnings: string[];
  mitigation: Mitigation[];
  /** Inputs that would resolve an unknown or low-confidence dimension. */
  missingInputs: string[];
}

export interface RiskAssessmentResult {
  algorithmVersion: string;
  configVersion: string;
  /** 0 to 100, one decimal. Higher is riskier. */
  overallScore: number;
  band: RiskBand;
  confidence: number;
  completeness: number;
  dimensions: DimensionResult[];
  unknownDimensions: RiskDimension[];
  disclaimer: string;
}

export const RISK_DISCLAIMER =
  "Heuristic risk index from 0 to 100. It is not a probability of failure and has not been validated against held out outcomes.";
