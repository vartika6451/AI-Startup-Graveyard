/**
 * Prisma adapters for risk data. UNCOMPILED: written without node_modules, prisma generate or
 * tsc, so type errors against the generated client are possible. Every query includes
 * ownerId in the WHERE clause, so a foreign id yields no row (routes return 404). There is no
 * cross-owner read path: ADMIN gets no override here.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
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

export function prismaAssessmentRepo(cfg: RiskConfig): RiskAssessmentRepo {
  return {
    async insert(ownerId, row) {
      const r = row.result;
      const roadmap = buildRoadmap(r, cfg);
      // One transaction: the assessment, its child rows and the append-only history entry.
      await prisma.$transaction(async (tx) => {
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

function toStored(r: {
  id: string; ownerId: string; startupId: string | null; ideaName: string; ideaKey: string; inputHash: string;
  methodVersion: string; configVersion: string; inputSnapshot: unknown; resultSnapshot: unknown; historySnapshot: unknown; createdAt: Date;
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

export const prismaSignalRepo: RiskSignalRepo = {
  async insert(ownerId, row) {
    await prisma.riskSignal.create({
      data: {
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
      },
    });
  },

  async get(ownerId, id) {
    const s = await prisma.riskSignal.findFirst({ where: { id, ownerId }, include: { evidence: true } });
    return s ? toSignal(s as unknown as SignalRow) : null;
  },

  async listByIdea(ownerId, ideaKeyValue) {
    const rows = await prisma.riskSignal.findMany({
      where: { ownerId, dedupeKey: { startsWith: `${ideaKeyValue}|` } },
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
  async insert(ownerId, row) {
    const x = row.result;
    await prisma.riskScenario.create({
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

  countByAssessment(ownerId, assessmentId) {
    return prisma.riskScenario.count({ where: { ownerId, assessmentId } });
  },
};
