import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { buildRoadmap } from "@/lib/risk/recommendations";
import { publicAssessment } from "@/lib/risk/public";
import { riskConfig, riskService } from "@/lib/risk-server";
import { idParamSchema } from "@/lib/validation/schemas";

/** Owner only. A missing assessment and someone else's assessment both give 404. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { id } = idParamSchema.parse(params);
  const a = await mapped(riskService(user.id).get(user.id, id));
  return privateJson(publicAssessment(a, buildRoadmap(a.result, riskConfig())));
});
