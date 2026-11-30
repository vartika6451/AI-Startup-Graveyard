import { withApiParams } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { publicScenario } from "@/lib/risk/public";
import { riskService } from "@/lib/risk-server";
import { RISK_BODY_MAX_BYTES, scenarioCreateSchema } from "@/lib/validation/risk-schemas";
import { idParamSchema } from "@/lib/validation/schemas";

/** Stored what-if runs for one of the caller's assessments. Every result is hypothetical. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { id } = idParamSchema.parse(params);
  const rows = await mapped(riskService(user.id).listScenarios(user.id, id));
  return privateJson({ data: rows.map(publicScenario) });
});

/** Runs and stores a what-if. The stored assessment is not changed. Capped per assessment. */
export const POST = withApiParams<{ id: string }>(async (request, params) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "risk:write");
  await enforceRateLimit(`risk:scenario:user:${user.id}`, RULES.riskScenario);

  const { id } = idParamSchema.parse(params);
  const spec = scenarioCreateSchema.parse(await readJsonBody(request, RISK_BODY_MAX_BYTES));
  const row = await mapped(riskService(user.id).runScenario(user.id, id, spec));
  await writeAudit({ userId: user.id, action: "risk.scenario.create", targetType: "RiskScenario", targetId: row.id, ip: clientIp(request) });
  return privateJson(publicScenario(row), { status: 201 });
});
