import { z } from "./index.ts";
import { FREE_TEXT_MAX, QUESTION_IDS } from "../risk/explain/questions.ts";
import { SCENARIO_KINDS } from "../risk/scenarios.ts";
import { SIGNAL_STATUSES } from "../risk/signals.ts";

/**
 * Request schemas for the Predictive Risk Engine. Unknown keys are stripped, so a request can
 * never carry an owner id, scores, weights, thresholds, origins or statuses other than the
 * listed ones. The idea payload (`input`) is validated field by field by validateRiskInput in
 * the engine, which rejects unknown shapes and bounds every number and string.
 */

/** Largest accepted JSON body for the risk routes. */
export const RISK_BODY_MAX_BYTES = 64 * 1024;

export const riskCreateSchema = z.object({
  startupId: z.string().uuid().optional(),
  input: z.unknown(),
});

export const riskListQuerySchema = z.object({
  page: z.number().coerce().int().min(1).max(5).default(1),
  pageSize: z.number().coerce().int().min(1).max(20).default(10),
  startupId: z.string().uuid().optional(),
});

export const signalPatchSchema = z.object({
  status: z.enum(SIGNAL_STATUSES),
});

export const scenarioCreateSchema = z.object({
  kind: z.enum(SCENARIO_KINDS),
  amount: z.number(),
});

export const explainRequestSchema = z.object({
  question: z.enum(QUESTION_IDS),
  text: z.string().max(FREE_TEXT_MAX * 2).optional(),
});

export const historyQuerySchema = z.object({
  limit: z.number().coerce().int().min(1).max(50).default(20),
});
