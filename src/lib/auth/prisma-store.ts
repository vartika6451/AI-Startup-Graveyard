import { prisma } from "@/lib/db";
import type { SessionStore } from "./session";

export const prismaSessionStore: SessionStore = {
  async createSession(data) {
    await prisma.session.create({ data });
  },

  async findSession(tokenHash) {
    const row = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!row) return null;
    return {
      session: {
        id: row.id,
        userId: row.userId,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
      },
      user: {
        id: row.user.id,
        name: row.user.name,
        email: row.user.email,
        role: row.user.role,
        persona: row.user.persona,
        createdAt: row.user.createdAt,
      },
    };
  },

  async revokeByTokenHash(tokenHash, now) {
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: now },
    });
  },

  async revokeAllForUser(userId, now) {
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  },
};
