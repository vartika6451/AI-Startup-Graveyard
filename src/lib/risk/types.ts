/**
 * Shared types for the predictive risk engine. Pure TypeScript, no Prisma, no enums (node
 * strip-types cannot run them). The score is a heuristic risk index, not a probability.
 */

export const DIMENSIONS = [
  "MARKET",
  "PRODUCT",
  "BUSINESS_MODEL",
  "COMPETITION",
  "FINANCIAL",
  "EXECUTION",
  "TECHNOLOGY",
  "REGULATORY",
] as const;
export type RiskDimension = (typeof DIMENSIONS)[number];

/** Display labels. REGULATORY covers regulatory and external factors. */
export const DIMENSION_LABELS: Record<RiskDimension, string> = {
  MARKET: "Market",
  PRODUCT: "Product",
  BUSINESS_MODEL: "Business model",
  COMPETITION: "Competition",
  FINANCIAL: "Financial",
  EXECUTION: "Execution",
  TECHNOLOGY: "Technology",
  REGULATORY: "Regulatory and external",
};

export const DATA_SOURCES = ["MEASURED", "USER_PROVIDED", "AI_GENERATED", "HISTORICAL"] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

export const BANDS = ["VERY_LOW", "LOW", "MODERATE", "HIGH", "CRITICAL"] as const;
export type RiskBand = (typeof BANDS)[number];

export const BAND_LABELS: Record<RiskBand, string> = { VERY_LOW: "Very Low", LOW: "Low", MODERATE: "Moderate", HIGH: "High", CRITICAL: "Critical" };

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
  /** Risk category of the score, null when the dimension could not be scored. */
  category: RiskBand | null;
  /** 0 to 1. */
  confidence: number;
  /** 0 to 1. Share of the inputs this dimension looks at that were provided. */
  dataCompleteness: number;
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
  /** 0 to 1 from evidence.sourceCount and evidence.completeness, null when not provided. Feeds confidence only. */
  evidenceQuality: number | null;
  dimensions: DimensionResult[];
  unknownDimensions: RiskDimension[];
  disclaimer: string;
}

export const RISK_DISCLAIMER =
  "Heuristic risk index from 0 to 100. It is not a probability of failure and has not been validated against held out outcomes.";
