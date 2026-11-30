import type { DimensionResult, RiskDimension } from "../types.ts";
import type { RiskInput } from "../input.ts";
import { scoreBusinessModel } from "./business-model.ts";
import { scoreCompetition } from "./competition.ts";
import { scoreEvidence } from "./evidence.ts";
import { scoreExecution } from "./execution.ts";
import { scoreFunding } from "./funding.ts";
import { scoreRegulatory } from "./regulatory.ts";
import { scoreSimilarity } from "./similarity.ts";
import { scoreTiming } from "./timing.ts";

export const SCORERS: Record<RiskDimension, (input: RiskInput, prior: number) => DimensionResult> = {
  COMPETITION: scoreCompetition,
  SIMILARITY: scoreSimilarity,
  BUSINESS_MODEL: scoreBusinessModel,
  FUNDING: scoreFunding,
  EVIDENCE: scoreEvidence,
  TIMING: scoreTiming,
  REGULATORY: scoreRegulatory,
  EXECUTION: scoreExecution,
};
