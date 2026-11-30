/**
 * Prisma adapter for CatalogRepo. UNCOMPILED and not run against Postgres.
 *
 * Search uses the generated "searchVector" tsvector column (migration 20260801000000). The
 * only raw SQL is a Prisma.sql tagged template: user derived terms are always bound
 * parameters, never concatenated. The only text joined into the statement is the constant
 * ' || ' separator (tsquery OR).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { toStartupRecord } from "../intelligence/row-mapper";
import type { StartupRow } from "../intelligence/row-mapper";
import type { CatalogRepo, StartupRecord } from "../intelligence/types";
import { MAX_IDS, MAX_TERMS, MAX_TERM_LENGTH, STARTUP_SELECT } from "./select";

/** Letters and digits only: a prefix term is bound as `term:*` for to_tsquery. */
function safePrefixTerm(t: string): string {
  return t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, MAX_TERM_LENGTH);
}

function boundedLimit(limit: number): number {
  return Math.max(1, Math.min(Math.floor(limit) || 1, 500));
}

async function loadInOrder(ids: string[]): Promise<StartupRecord[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.startup.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: STARTUP_SELECT,
  });
  const byId = new Map<string, StartupRow>(rows.map((r: StartupRow) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toStartupRecord(row)] : [];
  });
}

export const prismaCatalogRepo: CatalogRepo = {
  async findCandidates({ terms, limit, prefix }) {
    const take = boundedLimit(limit);
    const clean = terms
      .map((t) => (prefix ? safePrefixTerm(t) : t.slice(0, MAX_TERM_LENGTH)))
      .filter((t) => t !== "")
      .slice(0, MAX_TERMS);

    if (clean.length === 0) {
      const rows = await prisma.startup.findMany({
        where: { deletedAt: null },
        select: STARTUP_SELECT,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take,
      });
      return rows.map((r: StartupRow) => toStartupRecord(r));
    }

    const queries = clean.map((t) =>
      prefix ? Prisma.sql`to_tsquery('english', ${`${t}:*`})` : Prisma.sql`plainto_tsquery('english', ${t})`,
    );
    const tsquery = Prisma.join(queries, " || ");
    const hits = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "startups"
      WHERE "deletedAt" IS NULL AND "searchVector" @@ (${tsquery})
      ORDER BY ts_rank("searchVector", (${tsquery})) DESC, "id" ASC
      LIMIT ${take}
    `);
    return loadInOrder(hits.map((h) => h.id));
  },

  async getByIds(ids) {
    return loadInOrder([...new Set(ids)].slice(0, MAX_IDS));
  },
};
