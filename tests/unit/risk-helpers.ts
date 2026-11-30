import type { Field, RiskInput } from "../../src/lib/risk/input.ts";
import type { DataSource } from "../../src/lib/risk/types.ts";
import type {
  RiskAssessmentRepo, RiskScenarioRepo, RiskSignalRepo, StoredAssessment, StoredScenario, StoredSignal,
} from "../../src/lib/risk/services/risk-assessment-service.ts";
import { isOpen } from "../../src/lib/risk/signals.ts";
import type { SignalStatus } from "../../src/lib/risk/signals.ts";

export function f<T>(value: T, source: DataSource = "USER_PROVIDED"): Field<T> {
  return { value, source };
}

/**
 * Specified input, not every optional field. Dimension scores include +4 from history (4 failed of
 * 10 comparables, 10 * 0.4) for the six history-informed dimensions, and the worst case points of every
 * optional field left out (UNKNOWN_INPUT): MARKET 74, PRODUCT 61, BUSINESS_MODEL 64, COMPETITION 100
 * (clamped from 125), FINANCIAL 100 (clamped from 130), EXECUTION 95, TECHNOLOGY 96, REGULATORY 100
 * (clamped from 111).
 * Overall with default weights = (74 + 61 + 64 + 100 + 100) * 15 + 95 * 10 + 96 * 8 + 100 * 7 = 8403 / 100 = 84.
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

/**
 * Supplies every optional financial field with moderate values so the dimension has no unknown inputs
 * and does not saturate at 100. Runway stays 6 months (65 points) and funding dependency 0.4 (6 points).
 */
export function completeFinancial(i: RiskInput): RiskInput {
  Object.assign(i.financial!, {
    monthlyRevenueGrowthPct: f(8), profitable: f(false), debt: f(0), topCustomerSharePct: f(10), cac: f(100), ltv: f(300),
  });
  return i;
}

/** fullInput without the historical group, so dimension scores carry no history points. */
export function noHistoryInput(): RiskInput {
  const i = fullInput();
  delete i.similarity;
  return i;
}

export class MemAssessments implements RiskAssessmentRepo {
  rows: StoredAssessment[] = [];
  /** Signals are stored with the assessment, as the Prisma repository does in one transaction. */
  private sink: MemSignals;
  constructor(sink: MemSignals = new MemSignals()) {
    this.sink = sink;
  }
  async insert(ownerId: string, row: StoredAssessment, signals: StoredSignal[]) {
    this.rows.push({ ...row, ownerId });
    // Same rule as the Prisma repository: a key that is already open for this owner is not stored again.
    const open = new Set(this.sink.rows.filter((s) => s.ownerId === ownerId && isOpen(s.status)).map((s) => s.dedupeKey));
    const stored: StoredSignal[] = [];
    for (const s of signals) {
      if (open.has(s.dedupeKey)) continue;
      open.add(s.dedupeKey);
      this.sink.rows.push({ ...s, ownerId });
      stored.push(s);
    }
    return stored;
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
  async get(ownerId: string, id: string) {
    return this.rows.find((r) => r.id === id && r.ownerId === ownerId) ?? null;
  }
  async listByIdea(ownerId: string, key: string, opts: { openOnly?: boolean } = {}) {
    return this.rows.filter((r) => r.ownerId === ownerId && r.dedupeKey.startsWith(`${key}|`) && (!opts.openOnly || isOpen(r.status)));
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
  async insert(ownerId: string, row: StoredScenario, cap: number) {
    if (this.rows.filter((r) => r.ownerId === ownerId && r.assessmentId === row.assessmentId).length >= cap) return false;
    this.rows.push({ ...row, ownerId });
    return true;
  }
  async listByAssessment(ownerId: string, assessmentId: string) {
    return this.rows.filter((r) => r.ownerId === ownerId && r.assessmentId === assessmentId);
  }
}
