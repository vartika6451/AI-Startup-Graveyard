/**
 * Risk input model. Every measured field is tagged with its source so reliability can feed
 * confidence. Optional fields: absence means unknown, never zero or safe.
 */
import { DATA_SOURCES } from "./types.ts";
import type { DataSource } from "./types.ts";

export interface Field<T> {
  value: T;
  source: DataSource;
}

export const STAGES = ["EMERGING", "GROWING", "MATURE", "DECLINING"] as const;
export type MarketStage = (typeof STAGES)[number];
export const DATA_SENSITIVITY = ["NONE", "PERSONAL", "SENSITIVE"] as const;
export type DataSensitivity = (typeof DATA_SENSITIVITY)[number];

export interface RiskInput {
  ideaName: string;
  ideaText: string;
  competition?: {
    competitorCount?: Field<number>;
    /** 0 to 1, share of the market held by incumbents. */
    incumbentDominance?: Field<number>;
  };
  similarity?: {
    comparableCount?: Field<number>;
    failedCount?: Field<number>;
    /** 0 to 1, highest similarity among failed comparables. */
    topFailedSimilarity?: Field<number>;
  };
  businessModel?: {
    ltvCacRatio?: Field<number>;
    /** Percent, can be negative. */
    grossMarginPct?: Field<number>;
    revenueModelClear?: Field<boolean>;
    /** Monthly customer retention, percent 0 to 100. */
    monthlyRetentionPct?: Field<number>;
    /** Monthly revenue per customer, used by price scenarios. */
    pricePerMonth?: Field<number>;
  };
  financial?: {
    cashOnHand?: Field<number>;
    monthlyBurn?: Field<number>;
    monthlyRevenue?: Field<number>;
  };
  evidence?: {
    sourceCount?: Field<number>;
    /** 0 to 1. */
    completeness?: Field<number>;
  };
  timing?: {
    stage?: Field<MarketStage>;
    marketGrowthPct?: Field<number>;
  };
  regulatory?: {
    regulatedSector?: Field<boolean>;
    licensesRequired?: Field<number>;
    dataSensitivity?: Field<DataSensitivity>;
    countriesPlanned?: Field<number>;
  };
  execution?: {
    teamSize?: Field<number>;
    founderExperienceYears?: Field<number>;
    hasTechnicalFounder?: Field<boolean>;
    plannedLaunchMonths?: Field<number>;
  };
}

export const INPUT_LIMITS = { name: 200, text: 5000, money: 1e12, count: 1e6 } as const;

const RELIABILITY: Record<DataSource, number> = { MEASURED: 1, HISTORICAL: 0.9, USER_PROVIDED: 0.7, AI_GENERATED: 0.4 };

export function sourceReliability(s: DataSource): number {
  return RELIABILITY[s];
}

/** Mean reliability of the given fields scaled by how many of `expected` were present. */
export function fieldConfidence(fields: ReadonlyArray<Field<unknown> | undefined>, expected = fields.length): number {
  const present = fields.filter((f): f is Field<unknown> => f !== undefined);
  if (present.length === 0 || expected <= 0) return 0;
  const mean = present.reduce((a, f) => a + RELIABILITY[f.source], 0) / present.length;
  return round(mean * Math.min(1, present.length / expected), 3);
}

export function round(n: number, dp = 1): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

export function clamp(n: number, lo = 0, hi = 100): number {
  return Math.min(hi, Math.max(lo, n));
}

export type InputValidation = { ok: true; input: RiskInput } | { ok: false; errors: string[] };

type Rule = { kind: "num"; min: number; max: number } | { kind: "bool" } | { kind: "enum"; values: readonly string[] };

const SCHEMA: Record<string, Record<string, Rule>> = {
  competition: {
    competitorCount: { kind: "num", min: 0, max: INPUT_LIMITS.count },
    incumbentDominance: { kind: "num", min: 0, max: 1 },
  },
  similarity: {
    comparableCount: { kind: "num", min: 0, max: INPUT_LIMITS.count },
    failedCount: { kind: "num", min: 0, max: INPUT_LIMITS.count },
    topFailedSimilarity: { kind: "num", min: 0, max: 1 },
  },
  businessModel: {
    ltvCacRatio: { kind: "num", min: 0, max: 1000 },
    grossMarginPct: { kind: "num", min: -1000, max: 100 },
    revenueModelClear: { kind: "bool" },
    monthlyRetentionPct: { kind: "num", min: 0, max: 100 },
    pricePerMonth: { kind: "num", min: 0, max: INPUT_LIMITS.money },
  },
  financial: {
    cashOnHand: { kind: "num", min: 0, max: INPUT_LIMITS.money },
    monthlyBurn: { kind: "num", min: 0, max: INPUT_LIMITS.money },
    monthlyRevenue: { kind: "num", min: 0, max: INPUT_LIMITS.money },
  },
  evidence: {
    sourceCount: { kind: "num", min: 0, max: INPUT_LIMITS.count },
    completeness: { kind: "num", min: 0, max: 1 },
  },
  timing: {
    stage: { kind: "enum", values: STAGES },
    marketGrowthPct: { kind: "num", min: -100, max: 10000 },
  },
  regulatory: {
    regulatedSector: { kind: "bool" },
    licensesRequired: { kind: "num", min: 0, max: 1000 },
    dataSensitivity: { kind: "enum", values: DATA_SENSITIVITY },
    countriesPlanned: { kind: "num", min: 0, max: 250 },
  },
  execution: {
    teamSize: { kind: "num", min: 0, max: INPUT_LIMITS.count },
    founderExperienceYears: { kind: "num", min: 0, max: 80 },
    hasTechnicalFounder: { kind: "bool" },
    plannedLaunchMonths: { kind: "num", min: 0, max: 240 },
  },
};

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Validates an untrusted object. Rejects unknown keys, NaN, Infinity, out of range values and bad source tags. */
export function validateRiskInput(raw: unknown): InputValidation {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["input must be an object"] };
  const { ideaName, ideaText } = raw;
  if (typeof ideaName !== "string" || ideaName.trim() === "" || ideaName.length > INPUT_LIMITS.name) errors.push("ideaName must be 1 to 200 characters");
  if (typeof ideaText !== "string" || ideaText.trim() === "" || ideaText.length > INPUT_LIMITS.text) errors.push("ideaText must be 1 to 5000 characters");
  for (const key of Object.keys(raw)) {
    if (key !== "ideaName" && key !== "ideaText" && !(key in SCHEMA)) errors.push(`unknown field ${key}`);
  }
  for (const [group, rules] of Object.entries(SCHEMA)) {
    const g = raw[group];
    if (g === undefined) continue;
    if (!isObj(g)) {
      errors.push(`${group} must be an object`);
      continue;
    }
    for (const [k, v] of Object.entries(g)) {
      const rule = rules[k];
      const path = `${group}.${k}`;
      if (!rule) {
        errors.push(`unknown field ${path}`);
        continue;
      }
      if (v === undefined) continue;
      if (!isObj(v) || !(DATA_SOURCES as readonly string[]).includes(v.source as string)) {
        errors.push(`${path} must be { value, source } with a valid source`);
        continue;
      }
      const val = v.value;
      if (rule.kind === "num") {
        if (typeof val !== "number" || !Number.isFinite(val) || val < rule.min || val > rule.max) errors.push(`${path} must be a number from ${rule.min} to ${rule.max}`);
      } else if (rule.kind === "bool") {
        if (typeof val !== "boolean") errors.push(`${path} must be a boolean`);
      } else if (typeof val !== "string" || !rule.values.includes(val)) errors.push(`${path} must be one of ${rule.values.join(", ")}`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input: structuredClone(raw) as unknown as RiskInput };
}
