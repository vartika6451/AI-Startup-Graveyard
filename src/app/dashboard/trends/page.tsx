import React from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/server";
import TrendsClient from "./TrendsClient";

export const dynamic = "force-dynamic";

export default async function TrendsPage() {
  if (!(await getCurrentUser())) redirect("/login");

  const trends = await prisma.marketTrend.findMany({
    orderBy: {
      growthRate: "desc",
    },
  });

  return <TrendsClient trends={trends} />;
}
