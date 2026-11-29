import crypto from "node:crypto";
import type { AuthUser } from "./rbac.ts";
import { SESSION_TTL_MS } from "./constants.ts";

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SessionStore {
  createSession(data: {
    tokenHash: string;
    userId: string;
    expiresAt: Date;
    userAgent: string | null;
    ip: string | null;
  }): Promise<void>;
  findSession(tokenHash: string): Promise<{ session: SessionRecord; user: AuthUser } | null>;
  revokeByTokenHash(tokenHash: string, now: Date): Promise<void>;
  revokeAllForUser(userId: string, now: Date): Promise<void>;
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/** Only the SHA-256 of the token is stored, so a database leak does not yield usable sessions. */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function issueSession(
  store: SessionStore,
  userId: string,
  meta: { userAgent: string | null; ip: string | null },
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await store.createSession({ tokenHash: hashToken(token), userId, expiresAt, ...meta });
  return { token, expiresAt };
}

/** Returns the user for a valid, unexpired, unrevoked session; otherwise null. */
export async function validateSession(
  store: SessionStore,
  token: string | undefined | null,
  now: Date = new Date(),
): Promise<AuthUser | null> {
  if (!token || token.length > 256) return null;
  const found = await store.findSession(hashToken(token));
  if (!found) return null;
  if (found.session.revokedAt !== null) return null;
  if (found.session.expiresAt.getTime() <= now.getTime()) return null;
  return found.user;
}

export async function revokeSession(store: SessionStore, token: string | undefined | null, now: Date = new Date()): Promise<void> {
  if (!token) return;
  await store.revokeByTokenHash(hashToken(token), now);
}

export async function revokeAllSessions(store: SessionStore, userId: string, now: Date = new Date()): Promise<void> {
  await store.revokeAllForUser(userId, now);
}
