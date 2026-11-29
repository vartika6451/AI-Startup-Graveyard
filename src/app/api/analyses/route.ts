import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { listAnalyses } from "@/lib/services/analyses";
import { prismaAnalysisRepo } from "@/lib/services/analyses-repo";

export const GET = withApi(async () => {
  const user = await requireUser();
  const reports = await listAnalyses(prismaAnalysisRepo, user);
  return Response.json(reports.map((r) => ({
    id: r.id,
    startupIdea: r.startupIdea,
    analysisResult: r.analysisResult,
    createdAt: r.createdAt,
  })));
});
