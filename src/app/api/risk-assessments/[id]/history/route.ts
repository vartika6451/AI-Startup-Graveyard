import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, queryObject, requirePermission } from "@/lib/intelligence/http";
import { buildTrend } from "@/lib/risk/trend";
import { riskService } from "@/lib/risk-server";
import { historyQuerySchema } from "@/lib/validation/risk-schemas";
import { idParamSchema } from "@/lib/validation/schemas";

/** Score trend over the caller's assessments of the same idea. Not a forecast. */
export const GET = withApiParams<{ id: string }>(async (request, params) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { id } = idParamSchema.parse(params);
  const { limit } = historyQuerySchema.parse(queryObject(request.url));
  const service = riskService(user.id);
  const a = await mapped(service.get(user.id, id));
  const rows = await mapped(service.list(user.id, { limit, ideaKey: a.ideaKey }));
  return privateJson(buildTrend(rows));
});
