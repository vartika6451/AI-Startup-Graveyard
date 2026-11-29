import React from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/server";
import DatabaseClient from "./DatabaseClient";

export const dynamic = "force-dynamic";

export default async function DatabasePage() {
  if (!(await getCurrentUser())) redirect("/login");

  const startups = await prisma.startup.findMany({
    where: { deletedAt: null },
    include: {
      failureReasons: true,
      lessonsLearned: true,
    },
    orderBy: {
      fundingRaised: "desc",
    },
  });

  return <DatabaseClient initialStartups={startups} />;
}
