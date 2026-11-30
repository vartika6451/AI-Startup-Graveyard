import { withApiParams } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { buildRoadmap } from "@/lib/risk/recommendations";
import { explanationService, riskConfig, riskService, startupSources } from "@/lib/risk-server";
import { RISK_BODY_MAX_BYTES, explainRequestSchema } from "@/lib/validation/risk-schemas";
import { idParamSchema } from "@/lib/validation/schemas";

/**
 * Explains a stored assessment. Retrieval is limited to that assessment, its signals and the
 * stored sources of its linked startup. Scores in the response are the engine's. A language
 * model is optional (RISK_LLM_*) and its claims are dropped unless they cite retrieved evidence.
 */
export const POST = withApiParams<{ id: string }>(async (request, params) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "risk:explain");
  await enforceRateLimit(`risk:explain:user:${user.id}`, RULES.riskExplain);

  const { id } = idParamSchema.parse(params);
  const body = explainRequestSchema.parse(await readJsonBody(request, RISK_BODY_MAX_BYTES));
  const service = riskService(user.id);
  const assessment = await mapped(service.get(user.id, id));
  const signals = await mapped(service.listSignals(user.id, id));
  const sources = assessment.startupId ? ((await startupSources(assessment.startupId)) ?? []) : [];
  const explanation = await mapped(
    explanationService(user.id).explain(assessment, signals, body, { sources, roadmap: buildRoadmap(assessment.result, riskConfig()), signal: request.signal }),
  );
  await writeAudit({ userId: user.id, action: "risk.explain", targetType: "RiskAssessment", targetId: id, metadata: { question: body.question, mode: explanation.mode }, ip: clientIp(request) });
  return privateJson(explanation);
});
