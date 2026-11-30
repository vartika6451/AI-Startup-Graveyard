import { findCompetitors } from "../competitors.ts";
import type { CompetitorEntry, CompetitorProfile } from "../competitors.ts";
import { tokenize } from "../normalize.ts";
import type { CatalogRepo, StartupRecord } from "../types.ts";

function toCompetitorProfile(r: StartupRecord): CompetitorProfile {
  return {
    id: r.id,
    name: r.name,
    problem: r.problem ?? r.description,
    solution: r.solution ?? null,
    customerSegment: r.targetAudience ?? null,
    industry: r.industry ?? null,
    outcome: r.outcome ?? "UNKNOWN",
    foundedYear: r.foundedYear ?? null,
    knownCompetitorIds: r.knownCompetitorIds ?? [],
  };
}

export class CompetitorService {
  private catalog: CatalogRepo;

  constructor(catalog: CatalogRepo) {
    this.catalog = catalog;
  }

  /** Returns null when the startup does not exist (route maps to 404). */
  async forStartup(id: string, opts: { limit?: number; referenceYear?: number } = {}): Promise<CompetitorEntry[] | null> {
    const [subject] = await this.catalog.getByIds([id]);
    if (!subject) return null;
    const terms = [...new Set(tokenize(`${subject.name} ${subject.description}`))].slice(0, 30);
    const candidates = await this.catalog.findCandidates({ terms, limit: 300 });
    return findCompetitors(
      toCompetitorProfile(subject),
      candidates.filter((c) => c.id !== subject.id).map(toCompetitorProfile),
      { limit: opts.limit, referenceYear: opts.referenceYear },
    );
  }
}
