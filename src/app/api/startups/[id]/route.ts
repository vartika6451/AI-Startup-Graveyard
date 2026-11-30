import { prisma } from "@/lib/db";
import { withApiParams } from "@/lib/api/handler";
import { errors } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, publicStartup, requirePermission } from "@/lib/intelligence/http";
import { businessModelService, catalogRepo, evidenceService, outcomeService } from "@/lib/intelligence-server";
import { idParamSchema } from "@/lib/validation/schemas";

/** Startup details: record, failure reasons, lessons, business model, outcome timeline and evidence. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:read");
  await enforceRateLimit(`startups:detail:user:${user.id}`, RULES.startupDetail);

  const { id } = idParamSchema.parse(params);
  const [record] = await catalogRepo().getByIds([id]);
  if (!record) throw errors.notFound();

  const [reasons, lessons, businessModel, outcome, evidence] = await Promise.all([
    prisma.failureReason.findMany({ where: { startupId: id }, select: { id: true, category: true, description: true } }),
    prisma.lessonLearned.findMany({ where: { startupId: id }, select: { id: true, lesson: true } }),
    mapped(businessModelService().forStartup(id)),
    mapped(outcomeService().forStartup(id)),
    mapped(evidenceService().forStartup(id)),
  ]);

  return privateJson({
    startup: publicStartup(record),
    failureReasons: reasons,
    lessonsLearned: lessons,
    businessModel,
    outcome,
    evidence,
  });
});
