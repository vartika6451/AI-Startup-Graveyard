import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, privateJson, queryObject, requirePermission } from "@/lib/intelligence/http";
import { publicAssessmentSummary, publicAssessment, publicSignal } from "@/lib/risk/public";
import { riskService, startupExists } from "@/lib/risk-server";
import { RISK_BODY_MAX_BYTES, riskCreateSchema, riskListQuerySchema } from "@/lib/validation/risk-schemas";

/** Lists the caller's own assessments, newest first. Unauthorized or foreign rows never appear. */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { page, pageSize, startupId } = riskListQuerySchema.parse(queryObject(request.url));
  const rows = await mapped(riskService(user.id).list(user.id, { limit: page * pageSize, startupId }));
  const slice = rows.slice((page - 1) * pageSize, page * pageSize);
  return privateJson({ data: slice.map(publicAssessmentSummary), page, pageSize, hasMore: rows.length === page * pageSize });
});

/**
 * Scores an idea. Scores come only from the deterministic engine. The body cannot set an
 * owner, weights, thresholds or scores. The optional startupId must exist in the catalogue.
 */
export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "risk:write");
  await enforceRateLimit(`risk:create:user:${user.id}`, user.role === "FREE" ? RULES.riskCreateFree : RULES.riskCreate);

  const body = riskCreateSchema.parse(await readJsonBody(request, RISK_BODY_MAX_BYTES));
  if (body.startupId && !(await startupExists(body.startupId))) throw errors.notFound();
  const { assessment, signals, roadmap } = await mapped(
    riskService(user.id).assess(user.id, body.input, { signal: request.signal, startupId: body.startupId ?? null }),
  );
  await writeAudit({ userId: user.id, action: "risk.assessment.create", targetType: "RiskAssessment", targetId: assessment.id, ip: clientIp(request) });
  return privateJson({ assessment: publicAssessment(assessment, roadmap), signals: signals.map(publicSignal) }, { status: 201 });
});
