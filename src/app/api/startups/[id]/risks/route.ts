import { withApiParams } from "@/lib/api/handler";
import { errors } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { buildRoadmap } from "@/lib/risk/recommendations";
import { publicAssessment } from "@/lib/risk/public";
import { riskConfig, riskService, startupExists } from "@/lib/risk-server";
import { idParamSchema } from "@/lib/validation/schemas";

/** The caller's newest assessment linked to a catalogue startup. Null when they have none. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { id } = idParamSchema.parse(params);
  if (!(await startupExists(id))) throw errors.notFound();
  const a = await mapped(riskService(user.id).latestForStartup(user.id, id));
  return privateJson({ startupId: id, assessment: a ? publicAssessment(a, buildRoadmap(a.result, riskConfig())) : null });
});
