import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { competitorService } from "@/lib/intelligence-server";
import { competitorsRequestSchema } from "@/lib/validation/intelligence-schemas";

/** Competitors of a stored startup. Every entry carries a reason and a FACT or INFERRED basis. */
export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "intelligence:read");
  await enforceRateLimit(`intel:competitors:user:${user.id}`, RULES.intelCompetitors);

  const { startupId, limit } = competitorsRequestSchema.parse(await readJsonBody(request));
  const competitors = await mapped(competitorService().forStartup(startupId, { limit }));
  if (competitors === null) throw errors.notFound();
  return privateJson({
    startupId,
    competitors,
    note: "Same industry alone never creates a relationship. INFERRED entries are rule based, not verified facts.",
  });
});
