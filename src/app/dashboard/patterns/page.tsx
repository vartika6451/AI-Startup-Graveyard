import React from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/server";
import PatternsClient from "./PatternsClient";

export const dynamic = "force-dynamic";

export default async function PatternsPage() {
  if (!(await getCurrentUser())) redirect("/login");

  const failureReasons = await prisma.failureReason.findMany({
    include: {
      startup: {
        select: {
          name: true,
          fundingRaised: true,
        },
      },
    },
  });

  return <PatternsClient failureReasons={failureReasons} />;
}
