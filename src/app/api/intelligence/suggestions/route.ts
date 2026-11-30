import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, queryObject, requirePermission } from "@/lib/intelligence/http";
import { discoveryService } from "@/lib/intelligence-server";
import { suggestionsQuerySchema } from "@/lib/validation/intelligence-schemas";

/** Name autocomplete from stored startup names and aliases only. */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:read");
  await enforceRateLimit(`intel:suggest:user:${user.id}`, RULES.intelSuggest);

  const { q, limit } = suggestionsQuerySchema.parse(queryObject(request.url));
  const data = await mapped(discoveryService().suggestions(q, limit));
  return privateJson({ data });
});
