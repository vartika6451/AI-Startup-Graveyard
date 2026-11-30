import { withApi } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rate-limit/enforce";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { comparisonService } from "@/lib/intelligence-server";
import { compareRequestSchema } from "@/lib/validation/intelligence-schemas";

/** Compares 2 to 6 startups. With save=true the comparison is stored for the caller only. */
export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "intelligence:compare:own");
  await enforceRateLimit(`intel:compare:user:${user.id}`, RULES.intelCompare);

  const { ids, title, save } = compareRequestSchema.parse(await readJsonBody(request));
  const service = comparisonService();
  const comparison = await mapped(service.compare(ids));

  let saved: { id: string; title: string | null; createdAt: Date } | null = null;
  if (save) {
    const row = await mapped(service.saveResult(user.id, comparison, title));
    saved = { id: row.id, title: row.title, createdAt: row.createdAt };
    await writeAudit({
      userId: user.id,
      action: "comparison.create",
      targetType: "StartupComparison",
      targetId: row.id,
      ip: clientIp(request),
    });
  }
  return privateJson({ comparison, saved }, { status: saved ? 201 : 200 });
});
