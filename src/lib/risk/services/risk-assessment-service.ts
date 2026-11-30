/**
 * Orchestrates the pure risk engine, the history provider and the repositories. Every
 * repository method takes the owner id and must filter by it. Not-owned and missing both
 * surface as NOT_FOUND. A new assessment is always a new row: older assessments are kept.
 */
import { createHash, randomUUID } from "node:crypto";
import { ServiceError } from "../../intelligence/services/errors.ts";
import { resolveConfig } from "../config.ts";
import type { RiskConfig } from "../config.ts";
import { analyzeHistory, toSimilarityInput } from "../history.ts";
import type { HistoryAnalysis, RiskHistoryProvider } from "../history.ts";
import type { RiskInput } from "../input.ts";
import { validateRiskInput } from "../input.ts";
import { buildRoadmap } from "../recommendations.ts";
import type { RoadmapItem } from "../recommendations.ts";
import { simulateScenario, validateScenario } from "../scenarios.ts";
import type { ScenarioResult, ScenarioSpec } from "../scenarios.ts";
import { scoreInput } from "../scoring.ts";
import { assertTransition, dedupeSignals, detectSignals, ideaKey, isOpen } from "../signals.ts";
import type { SignalDraft, SignalStatus } from "../signals.ts";
import type { RiskAssessmentResult } from "../types.ts";

export interface StoredAssessment {
  id: string;
  ownerId: string;
  /** Catalogue startup this assessment is linked to, null for an ad-hoc idea. Optional for older rows. */
  startupId?: string | null;
  ideaName: string;
  ideaKey: string;
  inputHash: string;
  algorithmVersion: string;
  configVersion: string;
  input: RiskInput;
  result: RiskAssessmentResult;
  history: HistoryAnalysis | null;
  createdAt: string;
}

export interface StoredSignal extends SignalDraft {
  id: string;
  ownerId: string;
  assessmentId: string;
  createdAt: string;
}

export interface StoredScenario {
  id: string;
  ownerId: string;
  assessmentId: string;
  spec: ScenarioSpec;
  result: ScenarioResult;
  createdAt: string;
}

export interface RiskAssessmentRepo {
  insert(ownerId: string, row: StoredAssessment): Promise<void>;
  get(ownerId: string, id: string): Promise<StoredAssessment | null>;
  list(ownerId: string, opts: { limit: number; ideaKey?: string; startupId?: string }): Promise<StoredAssessment[]>;
}

export interface RiskSignalRepo {
  insert(ownerId: string, row: StoredSignal): Promise<void>;
  get(ownerId: string, id: string): Promise<StoredSignal | null>;
  listByIdea(ownerId: string, ideaKeyValue: string): Promise<StoredSignal[]>;
  listByAssessment(ownerId: string, assessmentId: string): Promise<StoredSignal[]>;
  /** Compare and set. Returns false when the stored status is not `from`. */
  updateStatus(ownerId: string, id: string, from: SignalStatus, to: SignalStatus): Promise<boolean>;
}

export interface RiskScenarioRepo {
  insert(ownerId: string, row: StoredScenario): Promise<void>;
  listByAssessment(ownerId: string, assessmentId: string): Promise<StoredScenario[]>;
  countByAssessment(ownerId: string, assessmentId: string): Promise<number>;
}

export interface RiskServiceDeps {
  assessments: RiskAssessmentRepo;
  signals: RiskSignalRepo;
  scenarios: RiskScenarioRepo;
  history?: RiskHistoryProvider;
  config?: RiskConfig;
  now?: () => Date;
  newId?: () => string;
}

export const MAX_SCENARIOS_PER_ASSESSMENT = 20;

function hashInput(input: RiskInput): string {
  return createHash("sha256").update(JSON.stringify(input, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))).digest("hex");
}

export class RiskAssessmentService {
  private d: RiskServiceDeps;
  private cfg: RiskConfig;

  constructor(deps: RiskServiceDeps) {
    this.d = deps;
    this.cfg = deps.config ?? resolveConfig();
  }

  private now(): string {
    return (this.d.now ?? (() => new Date()))().toISOString();
  }
  private id(): string {
    return (this.d.newId ?? randomUUID)();
  }

  /**
   * Validates, optionally enriches similarity from history (only when the caller gave none),
   * scores, stores a new assessment and creates new signals that are not already open.
   */
  async assess(ownerId: string, raw: unknown, opts: { signal?: AbortSignal; startupId?: string | null } = {}): Promise<{ assessment: StoredAssessment; signals: StoredSignal[]; roadmap: RoadmapItem[] }> {
    const v = validateRiskInput(raw);
    if (!v.ok) throw new ServiceError("INVALID", v.errors.join("; "));
    const input = v.input;
    let history: HistoryAnalysis | null = null;
    if (this.d.history && !input.similarity) {
      history = await analyzeHistory(this.d.history, { name: input.ideaName, text: input.ideaText }, { signal: opts.signal });
      const sim = toSimilarityInput(history);
      if (sim) input.similarity = sim;
    }
    const result = scoreInput(input, this.cfg);
    const key = ideaKey(input.ideaName, input.ideaText);
    const row: StoredAssessment = {
      id: this.id(),
      ownerId,
      startupId: opts.startupId ?? null,
      ideaName: input.ideaName,
      ideaKey: key,
      inputHash: hashInput(input),
      algorithmVersion: result.algorithmVersion,
      configVersion: result.configVersion,
      input,
      result,
      history,
      createdAt: this.now(),
    };
    await this.d.assessments.insert(ownerId, row);
    const existing = await this.d.signals.listByIdea(ownerId, key);
    const openKeys = new Set(existing.filter((s) => isOpen(s.status)).map((s) => s.dedupeKey));
    const fresh = dedupeSignals(detectSignals(result, key), openKeys);
    const signals: StoredSignal[] = [];
    for (const s of fresh) {
      const stored: StoredSignal = { ...s, id: this.id(), ownerId, assessmentId: row.id, createdAt: this.now() };
      await this.d.signals.insert(ownerId, stored);
      signals.push(stored);
    }
    return { assessment: row, signals, roadmap: buildRoadmap(result, this.cfg) };
  }

  async get(ownerId: string, id: string): Promise<StoredAssessment> {
    const a = await this.d.assessments.get(ownerId, id);
    if (!a) throw new ServiceError("NOT_FOUND", "assessment not found");
    return a;
  }

  /** Newest first. Trend view for one idea when ideaKey is given. */
  async list(ownerId: string, opts: { limit?: number; ideaKey?: string; startupId?: string } = {}): Promise<StoredAssessment[]> {
    const limit = Math.min(100, Math.max(1, Math.trunc(opts.limit ?? 20)));
    return this.d.assessments.list(ownerId, { limit, ideaKey: opts.ideaKey, startupId: opts.startupId });
  }

  /** Newest assessment of the caller linked to a startup, or null. */
  async latestForStartup(ownerId: string, startupId: string): Promise<StoredAssessment | null> {
    const rows = await this.d.assessments.list(ownerId, { limit: 1, startupId });
    return rows.find((r) => r.startupId === startupId) ?? null;
  }

  async listSignals(ownerId: string, assessmentId: string): Promise<StoredSignal[]> {
    await this.get(ownerId, assessmentId);
    return this.d.signals.listByAssessment(ownerId, assessmentId);
  }

  async transitionSignal(ownerId: string, signalId: string, to: SignalStatus): Promise<StoredSignal> {
    const s = await this.d.signals.get(ownerId, signalId);
    if (!s) throw new ServiceError("NOT_FOUND", "signal not found");
    assertTransition(s.status, to);
    const ok = await this.d.signals.updateStatus(ownerId, signalId, s.status, to);
    if (!ok) throw new ServiceError("INVALID", "signal status changed concurrently");
    return { ...s, status: to };
  }

  /** Runs and stores a what-if. The stored assessment input is not modified. */
  async runScenario(ownerId: string, assessmentId: string, rawSpec: unknown): Promise<StoredScenario> {
    const spec = validateScenario(rawSpec);
    const a = await this.get(ownerId, assessmentId);
    if ((await this.d.scenarios.countByAssessment(ownerId, assessmentId)) >= MAX_SCENARIOS_PER_ASSESSMENT) {
      throw new ServiceError("INVALID", `at most ${MAX_SCENARIOS_PER_ASSESSMENT} scenarios per assessment`);
    }
    const result = simulateScenario(a.input, spec, this.cfg);
    const row: StoredScenario = { id: this.id(), ownerId, assessmentId, spec, result, createdAt: this.now() };
    await this.d.scenarios.insert(ownerId, row);
    return row;
  }

  async listScenarios(ownerId: string, assessmentId: string): Promise<StoredScenario[]> {
    await this.get(ownerId, assessmentId);
    return this.d.scenarios.listByAssessment(ownerId, assessmentId);
  }
}
