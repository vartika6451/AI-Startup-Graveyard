import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import RiskClient from "./RiskClient";

export const dynamic = "force-dynamic";

export default async function RiskPage() {
  if (!(await getCurrentUser())) redirect("/login?next=/dashboard/risk");
  return <RiskClient />;
}
