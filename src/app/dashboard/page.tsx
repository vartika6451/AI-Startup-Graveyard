import React from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/server";
import DashboardClient from "./DashboardClient";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/dashboard");

  // Fetch statistics in parallel
  const [startupsCount, analysesCount, failureReasons, recentAnalyses, marketTrends] = await Promise.all([
    prisma.startup.count({ where: { deletedAt: null } }),
    prisma.startupAnalysis.count({ where: { userId: user.id, deletedAt: null } }),
    prisma.failureReason.findMany({
      select: {
        category: true,
      },
    }),
    prisma.startupAnalysis.findMany({
      where: { userId: user.id, deletedAt: null },
      take: 4,
      orderBy: {
        createdAt: "desc",
      },
      select: {
        id: true,
        startupIdea: true,
        createdAt: true,
      },
    }),
    prisma.marketTrend.findMany({
      orderBy: {
        growthRate: "desc",
      },
    }),
  ]);

  // Aggregate failure reason counts
  const categoryMap: Record<string, number> = {};
  failureReasons.forEach((r: { category: string }) => {
    categoryMap[r.category] = (categoryMap[r.category] || 0) + 1;
  });

  const failureCategoryCounts = Object.entries(categoryMap).map(([category, count]) => ({
    category,
    count,
  }));

  return (
    <DashboardClient
      startupsCount={startupsCount}
      analysesCount={analysesCount}
      failureCategoryCounts={failureCategoryCounts}
      recentAnalyses={recentAnalyses}
      marketTrends={marketTrends}
    />
  );
}
