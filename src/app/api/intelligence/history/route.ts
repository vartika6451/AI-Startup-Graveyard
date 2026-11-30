import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, queryObject, requirePermission } from "@/lib/intelligence/http";
import { discoveryService } from "@/lib/intelligence-server";
import { historyQuerySchema } from "@/lib/validation/intelligence-schemas";

/** The caller's own recent searches. The user id comes from the session, never from the request. */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:history:own");
  await enforceRateLimit(`intel:history:user:${user.id}`, RULES.intelHistory);

  const { limit } = historyQuerySchema.parse(queryObject(request.url));
  const rows = await mapped(discoveryService().recentSearches(user.id, limit));
  return privateJson({ data: rows });
});
