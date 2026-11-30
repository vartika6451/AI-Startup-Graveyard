/**
 * Prisma adapters for risk data. UNCOMPILED: written without node_modules, prisma generate or
 * tsc, so type errors against the generated client are possible. Every query includes
 * ownerId in the WHERE clause, so a foreign id yields no row (routes return 404). There is no
 * cross-owner read path: ADMIN gets no override here.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { resolveConfig } from "../risk/config";
import type { RiskConfig } from "../risk/config";
import { buildRoadmap } from "../risk/recommendations";
import type {
  RiskAssessmentRepo, RiskScenarioRepo, RiskSignalRepo, StoredAssessment, StoredScenario, StoredSignal,
} from "../risk/services/risk-assessment-service";
import type { SignalStatus } from "../risk/signals";
import type { EvidenceRef } from "../risk/types";

const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

type EvidenceKind = "MEASURED" | "USER_PROVIDED" | "AI_GENERATED" | "HISTORICAL";

/** Stored references mean HISTORICAL, a user supplied url means USER_PROVIDED, a model means AI_GENERATED. */
function evidenceKind(e: EvidenceRef, origin: "MEASURED" | "INFERRED" | "AI_GENERATED"): EvidenceKind {
  if (origin === "AI_GENERATED") return "AI_GENERATED";
  if (e.startupId || e.sourceId) return "HISTORICAL";
  if (e.sourceUrl) return "USER_PROVIDED";
  return "MEASURED";
}

const evidenceRow = (e: EvidenceRef, origin: "MEASURED" | "INFERRED" | "AI_GENERATED") => ({
  kind: evidenceKind(e, origin),
  note: e.note.slice(0, 1000),
  startupId: e.startupId ?? null,
  sourceId: e.sourceId ?? null,
  sourceUrl: e.sourceUrl ?? null,
});

const OPEN_STATUSES: SignalStatus[] = ["NEW", "ACKNOWLEDGED", "INVESTIGATING"];

export function prismaAssessmentRepo(cfg: RiskConfig): RiskAssessmentRepo {
  return {
    async insert(ownerId, row, signals) {
      const r = row.result;
      const roadmap = buildRoadmap(r, cfg);
      // One transaction: the assessment, its child rows, the append-only history entry and the new signals.
      return prisma.$transaction(async (tx) => {
        // Serialize writers for the same owner and idea, so two concurrent assessments cannot both
        // create the same open signal. The lock is released when the transaction ends.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`risk-signals:${ownerId}:${row.ideaKey}`}))`;
        const open = await tx.riskSignal.findMany({
          where: { ownerId, dedupeKey: { startsWith: `${row.ideaKey}|` }, status: { in: OPEN_STATUSES } },
          select: { dedupeKey: true },
        });
        const openKeys = new Set(open.map((s) => s.dedupeKey));
        const toStore: StoredSignal[] = [];
        for (const s of signals) {
          if (openKeys.has(s.dedupeKey)) continue;
          openKeys.add(s.dedupeKey);
          toStore.push(s);
        }
        await tx.riskAssessment.create({
          data: {
            id: row.id,
            ownerId,
            startupId: row.startupId ?? null,
            ideaName: row.ideaName,
            ideaKey: row.ideaKey,
            inputHash: row.inputHash,
            methodVersion: row.algorithmVersion,
            configVersion: row.configVersion,
            configSnapshot: json(cfg),
            overallScore: r.overallScore,
            band: r.band,
            confidence: r.confidence,
            completeness: r.completeness,
            evidenceQuality: r.evidenceQuality,
            inputSnapshot: json(row.input),
            resultSnapshot: json(r),
            historySnapshot: row.history ? json(row.history) : undefined,
            createdAt: new Date(row.createdAt),
            dimensionScores: {
              create: r.dimensions.map((d) => ({
                dimension: d.dimension,
                score: d.score,
                effectiveScore: d.effectiveScore,
                weight: cfg.weights[d.dimension],
                known: d.known,
                category: d.category,
                confidence: d.confidence,
                dataCompleteness: d.dataCompleteness,
                evidence: { create: d.evidence.map((e) => evidenceRow(e, "MEASURED")) },
              })),
            },
            recommendations: {
              create: roadmap.map((m) => ({ dimension: m.dimension, text: m.text, priority: m.priority, phase: m.phase, origin: m.origin, impact: m.impact })),
            },
          },
        });
        await tx.riskAssessmentHistory.create({
          data: {
            ownerId,
            assessmentId: row.id,
            startupId: row.startupId ?? null,
            ideaKey: row.ideaKey,
            methodVersion: row.algorithmVersion,
            overallScore: r.overallScore,
            band: r.band,
            confidence: r.confidence,
            dimensionScores: json(r.dimensions.map((d) => ({ dimension: d.dimension, score: d.score, effectiveScore: d.effectiveScore, known: d.known }))),
            createdAt: new Date(row.createdAt),
          },
        });
        for (const s of toStore) await tx.riskSignal.create({ data: signalData(ownerId, s) });
        return toStore;
      });
    },

    async get(ownerId, id) {
      const r = await prisma.riskAssessment.findFirst({ where: { id, ownerId } });
      return r ? toStored(r) : null;
    },

    async list(ownerId, opts) {
      const rows = await prisma.riskAssessment.findMany({
        where: { ownerId, ...(opts.ideaKey ? { ideaKey: opts.ideaKey } : {}), ...(opts.startupId ? { startupId: opts.startupId } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: Math.min(100, Math.max(1, opts.limit)),
      });
      return rows.map(toStored);
    },
  };
}

/** Stored config snapshot, re-validated. Null when it is missing or no longer valid. */
function configFrom(v: unknown): RiskConfig | null {
  try {
    return v && typeof v === "object" ? resolveConfig(v as Partial<RiskConfig>) : null;
  } catch {
    return null;
  }
}

function toStored(r: {
  id: string; ownerId: string; startupId: string | null; ideaName: string; ideaKey: string; inputHash: string;
  methodVersion: string; configVersion: string; configSnapshot: unknown; inputSnapshot: unknown; resultSnapshot: unknown; historySnapshot: unknown; createdAt: Date;
}): StoredAssessment {
  return {
    id: r.id,
    ownerId: r.ownerId,
    startupId: r.startupId,
    ideaName: r.ideaName,
    ideaKey: r.ideaKey,
    inputHash: r.inputHash,
    algorithmVersion: r.methodVersion,
    configVersion: r.configVersion,
    input: r.inputSnapshot as StoredAssessment["input"],
    result: r.resultSnapshot as StoredAssessment["result"],
    history: (r.historySnapshot ?? null) as StoredAssessment["history"],
    config: configFrom(r.configSnapshot),
    createdAt: r.createdAt.toISOString(),
  };
}

type SignalRow = {
  id: string; ownerId: string; assessmentId: string; dimension: StoredSignal["dimension"]; code: string; severity: StoredSignal["severity"];
  origin: StoredSignal["origin"]; title: string; dedupeKey: string; status: SignalStatus; detectedAt: Date;
  evidence: Array<{ note: string; startupId: string | null; sourceId: string | null; sourceUrl: string | null }>;
};

const toSignal = (s: SignalRow): StoredSignal => ({
  id: s.id,
  ownerId: s.ownerId,
  assessmentId: s.assessmentId,
  dimension: s.dimension,
  code: s.code,
  severity: s.severity,
  origin: s.origin,
  title: s.title,
  dedupeKey: s.dedupeKey,
  status: s.status,
  evidence: s.evidence.map((e) => ({ note: e.note, startupId: e.startupId, sourceId: e.sourceId, sourceUrl: e.sourceUrl })),
  createdAt: s.detectedAt.toISOString(),
});

const signalData = (ownerId: string, row: StoredSignal) => ({
  id: row.id,
  ownerId,
  assessmentId: row.assessmentId,
  dimension: row.dimension,
  code: row.code,
  severity: row.severity,
  origin: row.origin,
  title: row.title.slice(0, 300),
  dedupeKey: row.dedupeKey,
  status: row.status,
  detectedAt: new Date(row.createdAt),
  evidence: { create: row.evidence.map((e) => evidenceRow(e, row.origin)) },
});

export const prismaSignalRepo: RiskSignalRepo = {
  async get(ownerId, id) {
    const s = await prisma.riskSignal.findFirst({ where: { id, ownerId }, include: { evidence: true } });
    return s ? toSignal(s as unknown as SignalRow) : null;
  },

  async listByIdea(ownerId, ideaKeyValue, opts) {
    const rows = await prisma.riskSignal.findMany({
      where: { ownerId, dedupeKey: { startsWith: `${ideaKeyValue}|` }, ...(opts?.openOnly ? { status: { in: OPEN_STATUSES } } : {}) },
      include: { evidence: true },
      orderBy: [{ detectedAt: "desc" }, { id: "asc" }],
      take: 500,
    });
    return rows.map((s) => toSignal(s as unknown as SignalRow));
  },

  async listByAssessment(ownerId, assessmentId) {
    const rows = await prisma.riskSignal.findMany({
      where: { ownerId, assessmentId },
      include: { evidence: true },
      orderBy: [{ detectedAt: "asc" }, { id: "asc" }],
      take: 500,
    });
    return rows.map((s) => toSignal(s as unknown as SignalRow));
  },

  async updateStatus(ownerId, id, from, to) {
    // Compare and set in one statement, scoped to the owner.
    const res = await prisma.riskSignal.updateMany({ where: { id, ownerId, status: from }, data: { status: to } });
    return res.count === 1;
  },
};

export const prismaScenarioRepo: RiskScenarioRepo = {
  async insert(ownerId, row, cap) {
    const x = row.result;
    // Lock per assessment so the count and the write are one step. Released at the end of the transaction.
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`risk-scenarios:${ownerId}:${row.assessmentId}`}))`;
      if ((await tx.riskScenario.count({ where: { ownerId, assessmentId: row.assessmentId } })) >= cap) return false;
      await tx.riskScenario.create({
      data: {
        id: row.id,
        ownerId,
        assessmentId: row.assessmentId,
        kind: row.spec.kind,
        amount: row.spec.amount,
        createdAt: new Date(row.createdAt),
        result: {
          create: {
            refused: x.refused,
            overallScore: x.refused ? null : x.scenario.overallScore,
            band: x.refused ? null : x.scenario.band,
            delta: x.refused ? null : x.delta,
            assumptions: x.assumptions,
            resultSnapshot: json(x),
          },
        },
      },
      });
      return true;
    });
  },

  async listByAssessment(ownerId, assessmentId) {
    const rows = await prisma.riskScenario.findMany({
      where: { ownerId, assessmentId },
      include: { result: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
    });
    return rows.flatMap((r): StoredScenario[] =>
      r.result
        ? [{
            id: r.id,
            ownerId: r.ownerId,
            assessmentId: r.assessmentId,
            spec: { kind: r.kind as StoredScenario["spec"]["kind"], amount: r.amount },
            result: r.result.resultSnapshot as StoredScenario["result"],
            createdAt: r.createdAt.toISOString(),
          }]
        : [],
    );
  },
};
