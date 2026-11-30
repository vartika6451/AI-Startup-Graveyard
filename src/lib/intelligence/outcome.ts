/**
 * Outcome classification and timeline. Evidence driven: a startup is only labelled
 * SHUT_DOWN when an event or source says so. Acquisition is not failure. An inactive website
 * alone is never enough, so it yields UNKNOWN. A product shutdown (scope PRODUCT) does not
 * change the company outcome.
 */
import type { EventType, Outcome, OutcomeScope } from "./taxonomy.ts";

export interface OutcomeEvent {
  type: EventType;
  /** ISO date string or Date. null when unknown. */
  date?: string | Date | null;
  datePrecision?: "DAY" | "MONTH" | "YEAR";
  title?: string | null;
  outcomeScope?: OutcomeScope;
  sourceId?: string | null;
}

export interface OutcomeInput {
  /** Typed outcome already stored for the startup, if any. */
  storedOutcome?: Outcome;
  events?: OutcomeEvent[];
  websiteInactive?: boolean;
}

export interface OutcomeClassification {
  outcome: Outcome;
  scope: OutcomeScope;
  basis: "EVENT" | "STORED" | "NONE";
  reason: string;
  /** Source ids of the deciding events. Empty when none carried a source. */
  sourceIds: string[];
  /** True when the deciding events have no source id, so the label is unsourced. */
  unsourced: boolean;
}

function toTime(d: string | Date | null | undefined): number | null {
  if (d === null || d === undefined) return null;
  const t = d instanceof Date ? d.getTime() : Date.parse(d);
  return Number.isFinite(t) ? t : null;
}

export interface TimelineEntry {
  type: EventType;
  date: string | null;
  datePrecision: "DAY" | "MONTH" | "YEAR";
  title: string | null;
  outcomeScope: OutcomeScope;
  sourceId: string | null;
}

/** Sorted ascending by date, undated last. Keeps source id and date per event. Does not invent dates. */
export function buildTimeline(events: readonly OutcomeEvent[] | undefined): TimelineEntry[] {
  const list = (events ?? []).map((e, i) => ({ e, i, t: toTime(e.date) }));
  list.sort((a, b) => {
    if (a.t === null && b.t === null) return a.i - b.i;
    if (a.t === null) return 1;
    if (b.t === null) return -1;
    return a.t - b.t || a.i - b.i;
  });
  return list.map(({ e, t }) => ({
    type: e.type,
    date: t === null ? null : new Date(t).toISOString(),
    datePrecision: e.datePrecision ?? "YEAR",
    title: e.title ?? null,
    outcomeScope: e.outcomeScope ?? "COMPANY",
    sourceId: e.sourceId ?? null,
  }));
}

export function classifyOutcome(input: OutcomeInput): OutcomeClassification {
  const timeline = buildTimeline(input.events);
  const company = timeline.filter((e) => e.outcomeScope === "COMPANY");
  const productShutdown = timeline.some((e) => e.outcomeScope === "PRODUCT" && e.type === "SHUTDOWN");
  // Latest company-level terminal event decides. Dated events beat undated ones.
  const terminal = company.filter((e) => e.type === "ACQUISITION" || e.type === "SHUTDOWN");
  const decide = (e: TimelineEntry): OutcomeClassification => ({
    outcome: e.type === "ACQUISITION" ? "ACQUIRED" : "SHUT_DOWN",
    scope: "COMPANY",
    basis: "EVENT",
    reason: e.type === "ACQUISITION" ? "A company-level acquisition event is recorded. Acquisition is not treated as failure." : "A company-level shutdown event is recorded.",
    sourceIds: e.sourceId ? [e.sourceId] : [],
    unsourced: e.sourceId === null,
  });
  if (terminal.length > 0) {
    const dated = terminal.filter((e) => e.date !== null);
    return decide((dated.length > 0 ? dated : terminal)[(dated.length > 0 ? dated : terminal).length - 1]);
  }
  const pivot = company.filter((e) => e.type === "PIVOT");
  if (pivot.length > 0) {
    const e = pivot[pivot.length - 1];
    return { outcome: "PIVOTED", scope: "COMPANY", basis: "EVENT", reason: "A company-level pivot event is recorded.", sourceIds: e.sourceId ? [e.sourceId] : [], unsourced: e.sourceId === null };
  }
  if (input.storedOutcome && input.storedOutcome !== "UNKNOWN") {
    return { outcome: input.storedOutcome, scope: "COMPANY", basis: "STORED", reason: "Taken from the stored outcome. No event confirms it.", sourceIds: [], unsourced: true };
  }
  const why = productShutdown
    ? "Only a product-level shutdown is recorded, which does not establish a company outcome."
    : input.websiteInactive
      ? "The website is inactive, which alone is not evidence of a shutdown."
      : "No event or stored outcome establishes the outcome.";
  return { outcome: "UNKNOWN", scope: productShutdown ? "PRODUCT" : "COMPANY", basis: "NONE", reason: why, sourceIds: [], unsourced: false };
}
