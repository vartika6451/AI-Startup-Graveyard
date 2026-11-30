/**
 * Adapts Feature 01 services to the risk engine's RiskHistoryProvider. UNCOMPILED.
 * Read only. A startup whose outcome is not stored with a source is reported as such and the
 * engine excludes it from counts. Stated failure reasons are not passed on: they carry no
 * source id in the current schema, and the engine does not use unsourced reasons.
 */
import type { RiskHistoryProvider, HistoricalMatch } from "../risk/history";
import type { CatalogRepo } from "../intelligence/types";
import type { OutcomeService } from "../intelligence/services/outcome-service";
import type { StartupMatchingService } from "../intelligence/services/matching-service";

const MAX_COMPARABLES = 10;

export function featureOneHistoryProvider(deps: { matching: StartupMatchingService; outcomes: OutcomeService; catalog: CatalogRepo }): RiskHistoryProvider {
  return {
    async findSimilar(idea, opts) {
      const res = await deps.matching.match({ name: idea.name, description: idea.text }, { limit: Math.min(opts.limit, MAX_COMPARABLES), signal: opts.signal });
      const ids = res.results.map((r) => r.startupId).filter((x): x is string => typeof x === "string");
      const records = new Map((await deps.catalog.getByIds(ids)).map((r) => [r.id, r]));
      const out: HistoricalMatch[] = [];
      for (const m of res.results) {
        if (!m.startupId) continue;
        const view = await deps.outcomes.forStartup(m.startupId);
        const rec = records.get(m.startupId);
        out.push({
          startupId: m.startupId,
          name: m.name ?? rec?.name ?? "unnamed",
          similarity: Math.min(1, Math.max(0, m.score)),
          outcome: view?.classification.outcome ?? "UNKNOWN",
          outcomeSourceIds: view?.classification.sourceIds ?? [],
          industry: rec?.industry ?? null,
          businessModel: rec?.businessModelType ?? rec?.businessModel ?? null,
        });
      }
      return out;
    },
  };
}
