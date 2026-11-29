import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { deleteAnalysis, getAnalysis } from "@/lib/services/analyses";
import { prismaAnalysisRepo } from "@/lib/services/analyses-repo";
import { idParamSchema } from "@/lib/validation/schemas";
import { writeAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rate-limit/enforce";

export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  const { id } = idParamSchema.parse(params);
  const row = await getAnalysis(prismaAnalysisRepo, user, id);
  return Response.json({
    id: row.id,
    startupIdea: row.startupIdea,
    analysisResult: row.analysisResult,
    createdAt: row.createdAt,
  });
});

export const DELETE = withApiParams<{ id: string }>(async (request, params) => {
  const user = await requireUser();
  const { id } = idParamSchema.parse(params);
  await deleteAnalysis(prismaAnalysisRepo, user, id);
  await writeAudit({
    userId: user.id,
    action: "analysis.delete",
    targetType: "StartupAnalysis",
    targetId: id,
    ip: clientIp(request),
  });
  return Response.json({ success: true });
});
