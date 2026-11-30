import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, publicStartup, queryObject, requirePermission } from "@/lib/intelligence/http";
import { discoveryService } from "@/lib/intelligence-server";
import { searchQuerySchema } from "@/lib/validation/intelligence-schemas";

/** Full text search with filters, sorting and pagination. Records the query in the caller's history. */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:read");
  await enforceRateLimit(`intel:search:user:${user.id}`, RULES.intelSearch);

  const params = searchQuerySchema.parse(queryObject(request.url));
  const result = await mapped(discoveryService().search(params, user.id));

  return privateJson({
    data: result.items.map((r) => ({ ...publicStartup(r), relevance: r.relevance })),
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages: result.totalPages,
    truncated: result.truncated,
  });
});
