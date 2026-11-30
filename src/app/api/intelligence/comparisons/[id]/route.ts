import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { comparisonService } from "@/lib/intelligence-server";
import { idParamSchema } from "@/lib/validation/schemas";

/** Owner only. A comparison that does not exist or belongs to someone else gives 404. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:compare:own");
  await enforceRateLimit(`intel:comparisons:user:${user.id}`, RULES.intelComparisonsRead);

  const { id } = idParamSchema.parse(params);
  const { saved, result } = await mapped(comparisonService().get(user.id, id));
  return privateJson({
    id: saved.id,
    title: saved.title,
    createdAt: saved.createdAt,
    comparison: result,
  });
});

export const DELETE = withApiParams<{ id: string }>(async (request, params) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "intelligence:compare:own");
  await enforceRateLimit(`intel:comparisons-write:user:${user.id}`, RULES.intelComparisonsWrite);

  const { id } = idParamSchema.parse(params);
  await mapped(comparisonService().remove(user.id, id));
  await writeAudit({
    userId: user.id,
    action: "comparison.delete",
    targetType: "StartupComparison",
    targetId: id,
    ip: clientIp(request),
  });
  return privateJson({ success: true });
});
