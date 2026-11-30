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
export const PMF_LEVELS = ["NONE", "WEAK", "MODERATE", "STRONG"] as const;
export type PmfEvidence = (typeof PMF_LEVELS)[number];
export const TECH_MATURITY = ["EXPERIMENTAL", "EMERGING", "ESTABLISHED"] as const;
export type TechMaturity = (typeof TECH_MATURITY)[number];

/**
 * Fields named "...Risk", "...Dependency", "...Exposure", "...Level", "...Pressure", "...Strength",
 * "...Difficulty", "...Complexity" are 0 to 1 where higher is riskier. Fields named "...Clarity",
 * "...Readiness", "...Defensibility", "...Differentiation" are 0 to 1 where higher is better.
 * Absence always means unknown, never zero or safe.
 */
export interface RiskInput {
  ideaName: string;
  ideaText: string;
  /** A. Market. Timing is an indicator here (stage, growth, window). */
  market?: {
    stage?: Field<MarketStage>;
    /** Percent per year, can be negative. */
    marketGrowthPct?: Field<number>;
    marketSizeUsd?: Field<number>;
    validatedDemand?: Field<boolean>;
    /** 0 to 1, how crowded the market is. */
    saturation?: Field<number>;
    /** 0 to 1, regulatory or economic barriers to entering or serving the market. */
    barriersLevel?: Field<number>;
    changingNeeds?: Field<boolean>;
    /** Months before the market window is expected to close. */
    timingWindowMonths?: Field<number>;
  };
  /** B. Product. */
  product?: {
    problemGenuine?: Field<boolean>;
    valueClarity?: Field<number>;
    pmfEvidence?: Field<PmfEvidence>;
    differentiation?: Field<number>;
    /** 0 to 1, how likely customers are to switch to an alternative. */
    switchingLikelihood?: Field<number>;
    immatureTechDependence?: Field<boolean>;
  };
  /** C. Business model. */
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
  /** D. Competition. */
  competition?: {
    competitorCount?: Field<number>;
    /** 0 to 1, share of the market held by incumbents. */
    incumbentDominance?: Field<number>;
    directCompetitorCount?: Field<number>;
    indirectCompetitorCount?: Field<number>;
    substituteCount?: Field<number>;
    leaderStrength?: Field<number>;
    pricingPressure?: Field<number>;
    /** Higher is better. */
    defensibility?: Field<number>;
    newEntrantsPerYear?: Field<number>;
  };
  /** E. Financial. Runway needs cashOnHand and monthlyBurn. */
  financial?: {
    cashOnHand?: Field<number>;
    monthlyBurn?: Field<number>;
    monthlyRevenue?: Field<number>;
    monthlyRevenueGrowthPct?: Field<number>;
    profitable?: Field<boolean>;
    /** 0 to 1, share of operating funds that depends on outside funding. */
    fundingDependency?: Field<number>;
    debt?: Field<number>;
    /** Percent 0 to 100 of revenue from the largest customer. */
    topCustomerSharePct?: Field<number>;
    cac?: Field<number>;
    ltv?: Field<number>;
  };
  /** F. Execution. Team capability as a whole, never a judgment about an individual. */
  execution?: {
    teamSize?: Field<number>;
    teamExperienceYears?: Field<number>;
    hasTechnicalLead?: Field<boolean>;
    plannedLaunchMonths?: Field<number>;
    hiringDifficulty?: Field<number>;
    operationalComplexity?: Field<number>;
    /** 0 to 1, how much the plan depends on one or two people. */
    keyPersonDependency?: Field<number>;
    /** Higher is better. */
    scalingReadiness?: Field<number>;
    bottleneckCount?: Field<number>;
  };
  /** G. Technology. */
  technology?: {
    maturity?: Field<TechMaturity>;
    /** Higher is better. */
    infraScalability?: Field<number>;
    vendorDependency?: Field<number>;
    techDebtLevel?: Field<number>;
    securityExposure?: Field<number>;
    aiModelDependency?: Field<number>;
    ipConcern?: Field<boolean>;
    obsolescenceRisk?: Field<number>;
  };
  /** H. Regulatory and external. */
  regulatory?: {
    regulatedSector?: Field<boolean>;
    licensesRequired?: Field<number>;
    dataSensitivity?: Field<DataSensitivity>;
    countriesPlanned?: Field<number>;
    macroExposure?: Field<number>;
    supplyChainExposure?: Field<number>;
    politicalExposure?: Field<number>;
  };
  /** Not a dimension. Historical comparables feed indicators in six dimensions and the history analysis. */
  similarity?: {
    comparableCount?: Field<number>;
    failedCount?: Field<number>;
    /** 0 to 1, highest similarity among failed comparables. */
    topFailedSimilarity?: Field<number>;
  };
  /** Not a dimension. Evidence quality feeds overall confidence only. */
  evidence?: {
    sourceCount?: Field<number>;
    /** 0 to 1. */
    completeness?: Field<number>;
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

const UNIT: Rule = { kind: "num", min: 0, max: 1 };
const COUNT: Rule = { kind: "num", min: 0, max: INPUT_LIMITS.count };
const MONEY: Rule = { kind: "num", min: 0, max: INPUT_LIMITS.money };
const BOOL: Rule = { kind: "bool" };

const SCHEMA: Record<string, Record<string, Rule>> = {
  market: {
    stage: { kind: "enum", values: STAGES },
    marketGrowthPct: { kind: "num", min: -100, max: 10000 },
    marketSizeUsd: MONEY,
    validatedDemand: BOOL,
    saturation: UNIT,
    barriersLevel: UNIT,
    changingNeeds: BOOL,
    timingWindowMonths: { kind: "num", min: 0, max: 240 },
  },
  product: {
    problemGenuine: BOOL,
    valueClarity: UNIT,
    pmfEvidence: { kind: "enum", values: PMF_LEVELS },
    differentiation: UNIT,
    switchingLikelihood: UNIT,
    immatureTechDependence: BOOL,
  },
  businessModel: {
    ltvCacRatio: { kind: "num", min: 0, max: 1000 },
    grossMarginPct: { kind: "num", min: -1000, max: 100 },
    revenueModelClear: BOOL,
    monthlyRetentionPct: { kind: "num", min: 0, max: 100 },
    pricePerMonth: MONEY,
  },
  competition: {
    competitorCount: COUNT,
    incumbentDominance: UNIT,
    directCompetitorCount: COUNT,
    indirectCompetitorCount: COUNT,
    substituteCount: COUNT,
    leaderStrength: UNIT,
    pricingPressure: UNIT,
    defensibility: UNIT,
    newEntrantsPerYear: COUNT,
  },
  financial: {
    cashOnHand: MONEY,
    monthlyBurn: MONEY,
    monthlyRevenue: MONEY,
    monthlyRevenueGrowthPct: { kind: "num", min: -100, max: 10000 },
    profitable: BOOL,
    fundingDependency: UNIT,
    debt: MONEY,
    topCustomerSharePct: { kind: "num", min: 0, max: 100 },
    cac: MONEY,
    ltv: MONEY,
  },
  execution: {
    teamSize: COUNT,
    teamExperienceYears: { kind: "num", min: 0, max: 80 },
    hasTechnicalLead: BOOL,
    plannedLaunchMonths: { kind: "num", min: 0, max: 240 },
    hiringDifficulty: UNIT,
    operationalComplexity: UNIT,
    keyPersonDependency: UNIT,
    scalingReadiness: UNIT,
    bottleneckCount: COUNT,
  },
  technology: {
    maturity: { kind: "enum", values: TECH_MATURITY },
    infraScalability: UNIT,
    vendorDependency: UNIT,
    techDebtLevel: UNIT,
    securityExposure: UNIT,
    aiModelDependency: UNIT,
    ipConcern: BOOL,
    obsolescenceRisk: UNIT,
  },
  regulatory: {
    regulatedSector: BOOL,
    licensesRequired: { kind: "num", min: 0, max: 1000 },
    dataSensitivity: { kind: "enum", values: DATA_SENSITIVITY },
    countriesPlanned: { kind: "num", min: 0, max: 250 },
    macroExposure: UNIT,
    supplyChainExposure: UNIT,
    politicalExposure: UNIT,
  },
  similarity: {
    comparableCount: COUNT,
    failedCount: COUNT,
    topFailedSimilarity: UNIT,
  },
  evidence: {
    sourceCount: COUNT,
    completeness: UNIT,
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

/**
 * Evidence quality 0 to 1 from source count (5 or more sources is full) and completeness.
 * null when neither is provided. It scales confidence and is never a risk dimension.
 */
export function evidenceQuality(input: RiskInput): number | null {
  const n = input.evidence?.sourceCount?.value;
  const c = input.evidence?.completeness?.value;
  if (n === undefined && c === undefined) return null;
  const parts: number[] = [];
  if (n !== undefined) parts.push(Math.min(1, n / 5));
  if (c !== undefined) parts.push(c);
  return round(parts.reduce((a, b) => a + b, 0) / parts.length, 3);
}
