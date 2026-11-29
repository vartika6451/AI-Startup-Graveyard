import type { SessionRecord, SessionStore } from "../../src/lib/auth/session.ts";
import type { AuthUser } from "../../src/lib/auth/rbac.ts";

export function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Test User",
    email: "test@example.com",
    role: "FREE",
    persona: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

/** In-memory SessionStore standing in for the mocked prisma boundary. */
export class MemorySessionStore implements SessionStore {
  rows = new Map<string, { session: SessionRecord; user: AuthUser }>();
  users = new Map<string, AuthUser>();
  private counter = 0;

  addUser(user: AuthUser): void {
    this.users.set(user.id, user);
  }

  async createSession(data: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void> {
    const user = this.users.get(data.userId);
    if (!user) throw new Error("unknown user");
    this.counter += 1;
    this.rows.set(data.tokenHash, {
      session: { id: `s${this.counter}`, userId: data.userId, expiresAt: data.expiresAt, revokedAt: null },
      user,
    });
  }

  async findSession(tokenHash: string) {
    return this.rows.get(tokenHash) ?? null;
  }

  async revokeByTokenHash(tokenHash: string, now: Date): Promise<void> {
    const row = this.rows.get(tokenHash);
    if (row && row.session.revokedAt === null) row.session.revokedAt = now;
  }

  async revokeAllForUser(userId: string, now: Date): Promise<void> {
    for (const row of this.rows.values()) {
      if (row.session.userId === userId && row.session.revokedAt === null) row.session.revokedAt = now;
    }
  }
}
