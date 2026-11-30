/** Prisma adapters for EventRepo and SourceRepo (read only). UNCOMPILED. */
import { prisma } from "@/lib/db";
import type { OutcomeEvent } from "../intelligence/outcome";
import { SOURCE_TYPES, VERIFICATION_STATUSES, isOneOf } from "../intelligence/taxonomy";
import type { EventRepo, SourceRepo, StoredSource } from "../intelligence/services/evidence-service";
import type { EventType, OutcomeScope } from "../intelligence/taxonomy";

const MAX_ROWS = 200;

export const prismaEventRepo: EventRepo = {
  async listEvents(startupId) {
    const rows = await prisma.startupEvent.findMany({
      where: { startupId },
      select: { type: true, date: true, datePrecision: true, title: true, outcomeScope: true, sourceId: true },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      take: MAX_ROWS,
    });
    return rows.map(
      (r: { type: string; date: Date | null; datePrecision: "DAY" | "MONTH" | "YEAR"; title: string | null; outcomeScope: string; sourceId: string | null }): OutcomeEvent => ({
        type: r.type as EventType,
        date: r.date,
        datePrecision: r.datePrecision,
        title: r.title,
        outcomeScope: r.outcomeScope as OutcomeScope,
        sourceId: r.sourceId,
      }),
    );
  },
};

interface SourceRow {
  id: string;
  startupId: string;
  url: string;
  publisher: string | null;
  title: string | null;
  publishedAt: Date | null;
  sourceType: string;
  excerpt: string | null;
  claimKey: string | null;
  confidence: number | null;
  verificationStatus: string;
}

export const prismaSourceRepo: SourceRepo = {
  async list(startupId) {
    const rows = await prisma.startupSource.findMany({
      where: { startupId },
      select: {
        id: true, startupId: true, url: true, publisher: true, title: true, publishedAt: true,
        sourceType: true, excerpt: true, claimKey: true, confidence: true, verificationStatus: true,
      },
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: MAX_ROWS,
    });
    return rows.map((r: SourceRow): StoredSource => ({
      id: r.id,
      startupId: r.startupId,
      url: r.url,
      // The canonical form is recomputed from the stored URL by findDuplicateSources callers
      // that need it; the stored URL was validated on the way in.
      canonicalUrl: r.url,
      publisher: r.publisher,
      title: r.title,
      publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
      sourceType: isOneOf(SOURCE_TYPES, r.sourceType) ? r.sourceType : "OTHER",
      excerpt: r.excerpt,
      claimKey: r.claimKey,
      confidence: r.confidence,
      verificationStatus: isOneOf(VERIFICATION_STATUSES, r.verificationStatus) ? r.verificationStatus : "UNVERIFIED",
    }));
  },

  /** Writes are not exposed through any route in this feature. Sources are curated offline. */
  async add() {
    throw new Error("Source writes are not supported through the application");
  },
};
