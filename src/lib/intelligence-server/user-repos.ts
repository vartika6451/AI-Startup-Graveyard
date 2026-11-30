/**
 * Prisma adapters for user owned data. Every query is scoped by userId in the WHERE clause,
 * so a foreign id yields no row (route returns 404). UNCOMPILED.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ComparisonRepo, SavedComparison } from "../intelligence/services/comparison-service";
import type { HistoryEntry, SearchHistoryRepo } from "../intelligence/services/discovery";
import type { SearchFilters } from "../intelligence/types";

const COMPARISON_SELECT = { id: true, userId: true, startupIds: true, title: true, createdAt: true } as const;

export const prismaComparisonRepo: ComparisonRepo = {
  create(userId, data) {
    return prisma.startupComparison.create({
      data: { userId, startupIds: data.startupIds, title: data.title },
      select: COMPARISON_SELECT,
    }) as Promise<SavedComparison>;
  },

  listByUser(userId, limit) {
    return prisma.startupComparison.findMany({
      where: { userId, deletedAt: null },
      select: COMPARISON_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: limit,
    }) as Promise<SavedComparison[]>;
  },

  getForUser(id, userId) {
    return prisma.startupComparison.findFirst({
      where: { id, userId, deletedAt: null },
      select: COMPARISON_SELECT,
    }) as Promise<SavedComparison | null>;
  },

  async deleteForUser(id, userId) {
    const result = await prisma.startupComparison.updateMany({
      where: { id, userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return result.count > 0;
  },
};

export const prismaHistoryRepo: SearchHistoryRepo = {
  async add(userId, query, filters) {
    await prisma.searchHistory.create({
      data: {
        userId,
        query: query.slice(0, 200),
        filters: filters === null ? undefined : (JSON.parse(JSON.stringify(filters)) as Prisma.InputJsonValue),
      },
    });
  },

  async list(userId, limit) {
    const rows = await prisma.searchHistory.findMany({
      where: { userId },
      select: { id: true, query: true, filters: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: limit,
    });
    return rows.map(
      (r: { id: string; query: string; filters: unknown; createdAt: Date }): HistoryEntry => ({
        id: r.id,
        query: r.query,
        filters: (r.filters ?? null) as SearchFilters | null,
        createdAt: r.createdAt,
      }),
    );
  },
};
