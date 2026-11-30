import type { Field, RiskInput } from "../../src/lib/risk/input.ts";
import type { DataSource } from "../../src/lib/risk/types.ts";
import type {
  RiskAssessmentRepo, RiskScenarioRepo, RiskSignalRepo, StoredAssessment, StoredScenario, StoredSignal,
} from "../../src/lib/risk/services/risk-assessment-service.ts";
import type { SignalStatus } from "../../src/lib/risk/signals.ts";

export function f<T>(value: T, source: DataSource = "USER_PROVIDED"): Field<T> {
  return { value, source };
}

/**
 * Fully specified input. Hand-computed dimension scores (each of the six history-informed
 * dimensions includes +4 from 4 failed of 10 comparables, 10 * 0.4):
 * MARKET 14, PRODUCT 51, BUSINESS_MODEL 64, COMPETITION 75, FINANCIAL 75, EXECUTION 50,
 * TECHNOLOGY 29, REGULATORY 66. Overall with default weights = 5379 / 100 = 53.8.
 */
export function fullInput(): RiskInput {
  return {
    ideaName: "Test idea",
    ideaText: "A synthetic idea used only in tests",
    market: { stage: f("GROWING"), marketGrowthPct: f(30), validatedDemand: f(true), saturation: f(0.5) },
    product: { problemGenuine: f(true), valueClarity: f(0.6), pmfEvidence: f("MODERATE"), differentiation: f(0.5), switchingLikelihood: f(0.4) },
    businessModel: { ltvCacRatio: f(2), grossMarginPct: f(40), revenueModelClear: f(true), monthlyRetentionPct: f(85) },
    competition: { competitorCount: f(5), incumbentDominance: f(0.5), defensibility: f(0.6) },
    financial: { cashOnHand: f(120000), monthlyBurn: f(20000), monthlyRevenue: f(0), fundingDependency: f(0.4) },
    execution: { teamSize: f(3), teamExperienceYears: f(3), hasTechnicalLead: f(true), plannedLaunchMonths: f(10), keyPersonDependency: f(0.4) },
    technology: { maturity: f("ESTABLISHED"), vendorDependency: f(0.4), techDebtLevel: f(0.2) },
    regulatory: { regulatedSector: f(true), licensesRequired: f(1), dataSensitivity: f("PERSONAL") },
    similarity: { comparableCount: f(10, "HISTORICAL"), failedCount: f(4, "HISTORICAL"), topFailedSimilarity: f(0.8, "HISTORICAL") },
    evidence: { sourceCount: f(4, "MEASURED"), completeness: f(0.5, "MEASURED") },
  };
}

/** fullInput without the historical group, so dimension scores carry no history points. */
export function noHistoryInput(): RiskInput {
  const i = fullInput();
  delete i.similarity;
  return i;
}

export class MemAssessments implements RiskAssessmentRepo {
  rows: StoredAssessment[] = [];
  async insert(ownerId: string, row: StoredAssessment) {
    this.rows.push({ ...row, ownerId });
  }
  async get(ownerId: string, id: string) {
    return this.rows.find((r) => r.id === id && r.ownerId === ownerId) ?? null;
  }
  async list(ownerId: string, opts: { limit: number; ideaKey?: string; startupId?: string }) {
    return this.rows
      .filter((r) => r.ownerId === ownerId && (!opts.ideaKey || r.ideaKey === opts.ideaKey) && (!opts.startupId || r.startupId === opts.startupId))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, opts.limit);
  }
}

export class MemSignals implements RiskSignalRepo {
  rows: StoredSignal[] = [];
  async insert(ownerId: string, row: StoredSignal) {
    this.rows.push({ ...row, ownerId });
  }
  async get(ownerId: string, id: string) {
    return this.rows.find((r) => r.id === id && r.ownerId === ownerId) ?? null;
  }
  async listByIdea(ownerId: string, key: string) {
    return this.rows.filter((r) => r.ownerId === ownerId && r.dedupeKey.startsWith(`${key}|`));
  }
  async listByAssessment(ownerId: string, assessmentId: string) {
    return this.rows.filter((r) => r.ownerId === ownerId && r.assessmentId === assessmentId);
  }
  async updateStatus(ownerId: string, id: string, from: SignalStatus, to: SignalStatus) {
    const r = this.rows.find((x) => x.id === id && x.ownerId === ownerId);
    if (!r || r.status !== from) return false;
    r.status = to;
    return true;
  }
}

export class MemScenarios implements RiskScenarioRepo {
  rows: StoredScenario[] = [];
  async insert(ownerId: string, row: StoredScenario) {
    this.rows.push({ ...row, ownerId });
  }
  async listByAssessment(ownerId: string, assessmentId: string) {
    return this.rows.filter((r) => r.ownerId === ownerId && r.assessmentId === assessmentId);
  }
  async countByAssessment(ownerId: string, assessmentId: string) {
    return (await this.listByAssessment(ownerId, assessmentId)).length;
  }
}
