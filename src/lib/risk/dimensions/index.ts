import type { DimensionResult, RiskDimension } from "../types.ts";
import type { RiskInput } from "../input.ts";
import { scoreBusinessModel } from "./business-model.ts";
import { scoreCompetition } from "./competition.ts";
import { scoreExecution } from "./execution.ts";
import { scoreFinancial } from "./financial.ts";
import { scoreMarket } from "./market.ts";
import { scoreProduct } from "./product.ts";
import { scoreRegulatory } from "./regulatory.ts";
import { scoreTechnology } from "./technology.ts";

export const SCORERS: Record<RiskDimension, (input: RiskInput, prior: number) => DimensionResult> = {
  MARKET: scoreMarket,
  PRODUCT: scoreProduct,
  BUSINESS_MODEL: scoreBusinessModel,
  COMPETITION: scoreCompetition,
  FINANCIAL: scoreFinancial,
  EXECUTION: scoreExecution,
  TECHNOLOGY: scoreTechnology,
  REGULATORY: scoreRegulatory,
};
