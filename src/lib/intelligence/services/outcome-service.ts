import { buildTimeline, classifyOutcome } from "../outcome.ts";
import type { OutcomeClassification, OutcomeEvent, TimelineEntry } from "../outcome.ts";
import type { CatalogRepo } from "../types.ts";

export interface EventRepo {
  listEvents(startupId: string): Promise<OutcomeEvent[]>;
}

export interface StartupOutcomeView {
  classification: OutcomeClassification;
  timeline: TimelineEntry[];
}

export class OutcomeService {
  private catalog: CatalogRepo;
  private events: EventRepo;

  constructor(catalog: CatalogRepo, events: EventRepo) {
    this.catalog = catalog;
    this.events = events;
  }

  async forStartup(id: string): Promise<StartupOutcomeView | null> {
    const [r] = await this.catalog.getByIds([id]);
    if (!r) return null;
    const events = await this.events.listEvents(id);
    return {
      classification: classifyOutcome({ storedOutcome: r.outcome, events }),
      timeline: buildTimeline(events),
    };
  }
}
