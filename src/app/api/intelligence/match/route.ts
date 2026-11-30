import { withApi } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { matchingService } from "@/lib/intelligence-server";
import { matchRequestSchema } from "@/lib/validation/intelligence-schemas";

/**
 * Finds stored startups similar to a submitted idea. The idea text is never given to a model
 * with database access and never interpolated into SQL. If an embedding provider is
 * configured the text is sent to it (see DATA_SOURCES.md); otherwise matching is lexical.
 */
export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "intelligence:match");
  await enforceRateLimit(`intel:match:user:${user.id}`, RULES.intelMatch);

  const body = matchRequestSchema.parse(await readJsonBody(request));
  const result = await mapped(matchingService(user.id).match(body, { limit: 10, signal: request.signal }));
  return privateJson(result);
});
