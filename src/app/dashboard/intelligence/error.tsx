"use client";

import React from "react";

export default function IntelligenceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="p-6 rounded-xl border border-destructive/30 bg-destructive/5 space-y-3">
      <h1 className="text-xl font-bold">Startup Intelligence could not be loaded</h1>
      <p className="text-sm text-muted-foreground">Something went wrong. Your data was not changed.</p>
      <button
        onClick={reset}
        className="px-4 py-2 rounded-lg border border-border bg-card text-sm font-semibold hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-primary"
      >
        Try again
      </button>
    </div>
  );
}
