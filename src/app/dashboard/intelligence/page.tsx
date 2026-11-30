import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import IntelligenceClient from "./IntelligenceClient";

export const dynamic = "force-dynamic";

export default async function IntelligencePage() {
  if (!(await getCurrentUser())) redirect("/login?next=/dashboard/intelligence");
  return <IntelligenceClient />;
}
