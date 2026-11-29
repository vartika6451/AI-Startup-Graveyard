import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { listAnalyses } from "@/lib/services/analyses";
import { prismaAnalysisRepo } from "@/lib/services/analyses-repo";
import type { StartupAnalysisResult } from "@/lib/services/analytics";
import SavedClient from "./SavedClient";

export const dynamic = "force-dynamic";

export default async function SavedPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/dashboard/saved");

  const reports = await listAnalyses(prismaAnalysisRepo, user);

  const formattedReports = reports.map((r) => ({
    id: r.id,
    startupIdea: r.startupIdea,
    analysisResult: r.analysisResult as StartupAnalysisResult,
    createdAt: r.createdAt.toISOString(),
  }));

  return <SavedClient initialReports={formattedReports} />;
}
