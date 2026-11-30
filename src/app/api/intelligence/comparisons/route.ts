import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, queryObject, requirePermission } from "@/lib/intelligence/http";
import { comparisonService } from "@/lib/intelligence-server";
import { historyQuerySchema } from "@/lib/validation/intelligence-schemas";

/** Lists the caller's own saved comparisons. */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:compare:own");
  await enforceRateLimit(`intel:comparisons:user:${user.id}`, RULES.intelComparisonsRead);

  const { limit } = historyQuerySchema.parse(queryObject(request.url));
  const rows = await mapped(comparisonService().list(user.id, limit));
  return privateJson({
    data: rows.map((r) => ({ id: r.id, title: r.title, startupIds: r.startupIds, createdAt: r.createdAt })),
  });
});
