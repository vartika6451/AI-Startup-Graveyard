import { z } from "./index.ts";
import {
  BUSINESS_MODEL_TYPES, FUNDING_STAGES, INDUSTRIES, OUTCOMES,
} from "../intelligence/taxonomy.ts";

/**
 * Request schemas for the Startup Intelligence Engine. Unknown keys are stripped by the
 * object schema, so a request can never carry matching weights or algorithm settings into
 * the services: weights are not part of any schema here.
 */

export const SEARCH_SORTS = [
  "relevance", "name_asc", "name_desc", "founded_desc", "founded_asc", "funding_desc", "funding_asc",
] as const;

const filterShape = {
  industry: z.enum(INDUSTRIES).optional(),
  outcome: z.enum(OUTCOMES).optional(),
  fundingStage: z.enum(FUNDING_STAGES).optional(),
  country: z.string().trim().min(2).max(100).optional(),
  businessModel: z.enum(BUSINESS_MODEL_TYPES).optional(),
};

export const searchQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  ...filterShape,
  sort: z.enum(SEARCH_SORTS).default("relevance"),
  page: z.number().coerce().int().min(1).max(1000).default(1),
  pageSize: z.number().coerce().int().min(1).max(50).default(20),
});

export const matchRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().min(10).max(5000),
  filters: z.object(filterShape).optional(),
});

export const competitorsRequestSchema = z.object({
  startupId: z.string().uuid(),
  limit: z.number().coerce().int().min(1).max(50).default(20),
});

export const compareRequestSchema = z.object({
  ids: z.array(z.string().uuid()).min(2).max(6),
  title: z.string().trim().min(1).max(120).optional(),
  save: z.boolean().default(false),
});

export const historyQuerySchema = z.object({
  limit: z.number().coerce().int().min(1).max(50).default(20),
});

export const suggestionsQuerySchema = z.object({
  q: z.string().trim().min(2).max(100),
  limit: z.number().coerce().int().min(1).max(10).default(8),
});

/** Legacy /api/startups filters plus pagination. Sorting is limited to indexed columns. */
export const STARTUP_LIST_SORTS = ["funding_desc", "funding_asc", "name_asc", "name_desc", "founded_desc", "founded_asc"] as const;

export const startupsListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(50).optional(),
  industry: z.string().trim().max(100).optional(),
  sort: z.enum(STARTUP_LIST_SORTS).default("funding_desc"),
  page: z.number().coerce().int().min(1).max(1000).default(1),
  pageSize: z.number().coerce().int().min(1).max(50).default(20),
});

/** Only csv is supported. PDF export is intentionally absent (no PDF dependency). */
export const exportQuerySchema = z.object({
  comparisonId: z.string().uuid(),
  format: z.enum(["csv"]).default("csv"),
});
