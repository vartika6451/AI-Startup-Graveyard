import { prisma } from "@/lib/db";
import type { AnalysisRepo } from "./analyses";

export const prismaAnalysisRepo: AnalysisRepo = {
  listByUser(userId) {
    return prisma.startupAnalysis.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
  },

  findByIdAndUser(id, userId) {
    return prisma.startupAnalysis.findFirst({ where: { id, userId, deletedAt: null } });
  },

  async softDeleteOwned(id, userId, now) {
    const result = await prisma.startupAnalysis.updateMany({
      where: { id, userId, deletedAt: null },
      data: { deletedAt: now },
    });
    return result.count > 0;
  },
};
