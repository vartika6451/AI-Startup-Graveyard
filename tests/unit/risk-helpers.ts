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
 * Fully specified input. Hand-computed dimension scores:
 * COMPETITION 65, SIMILARITY 64, BUSINESS_MODEL 60, FUNDING 65, EVIDENCE 45, TIMING 15,
 * REGULATORY 66, EXECUTION 40. Overall with default weights = 5443 / 100 = 54.4.
 */
export function fullInput(): RiskInput {
  return {
    ideaName: "Test idea",
    ideaText: "A synthetic idea used only in tests",
    competition: { competitorCount: f(5), incumbentDominance: f(0.5) },
    similarity: { comparableCount: f(10, "HISTORICAL"), failedCount: f(4, "HISTORICAL"), topFailedSimilarity: f(0.8, "HISTORICAL") },
    businessModel: { ltvCacRatio: f(2), grossMarginPct: f(40), revenueModelClear: f(true), monthlyRetentionPct: f(85) },
    financial: { cashOnHand: f(120000), monthlyBurn: f(20000), monthlyRevenue: f(0) },
    evidence: { sourceCount: f(4, "MEASURED"), completeness: f(0.5, "MEASURED") },
    timing: { stage: f("GROWING"), marketGrowthPct: f(30) },
    regulatory: { regulatedSector: f(true), licensesRequired: f(1), dataSensitivity: f("PERSONAL") },
    execution: { teamSize: f(3), founderExperienceYears: f(3), hasTechnicalFounder: f(true), plannedLaunchMonths: f(10) },
  };
}

export class MemAssessments implements RiskAssessmentRepo {
  rows: StoredAssessment[] = [];
  async insert(ownerId: string, row: StoredAssessment) {
    this.rows.push({ ...row, ownerId });
  }
  async get(ownerId: string, id: string) {
    return this.rows.find((r) => r.id === id && r.ownerId === ownerId) ?? null;
  }
  async list(ownerId: string, opts: { limit: number; ideaKey?: string }) {
    return this.rows
      .filter((r) => r.ownerId === ownerId && (!opts.ideaKey || r.ideaKey === opts.ideaKey))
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
