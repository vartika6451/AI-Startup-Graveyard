import React from "react";
import { SkeletonBlock } from "@/components/risk/Skeleton";

export default function RiskLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading risk assessment</span>
      <SkeletonBlock className="h-8 w-64" />
      <SkeletonBlock className="h-32 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <SkeletonBlock className="h-64" />
        <SkeletonBlock className="h-64" />
      </div>
    </div>
  );
}
