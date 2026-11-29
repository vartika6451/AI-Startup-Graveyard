import { cookies } from "next/headers";
import { SESSION_COOKIE, SESSION_TTL_MS } from "./constants";
import { authorize } from "./rbac";
import type { AuthUser, Role } from "./rbac";
import { issueSession, revokeSession, validateSession } from "./session";
import { prismaSessionStore } from "./prisma-store";
import { clientIp } from "../rate-limit/enforce";

/** Resolves the current user from the session cookie by looking it up in the Session table. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return validateSession(prismaSessionStore, token);
}

/** Throws 401 (no session) or 403 (role not allowed). Use inside withApi handlers. */
export async function requireUser(allowed?: readonly Role[]): Promise<AuthUser> {
  return authorize(await getCurrentUser(), allowed);
}

export async function startSession(userId: string, request: Request): Promise<void> {
  const { token, expiresAt } = await issueSession(prismaSessionStore, userId, {
    userAgent: request.headers.get("user-agent")?.slice(0, 255) ?? null,
    ip: clientIp(request),
  });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    expires: expiresAt,
    path: "/",
  });
}

export async function endSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  await revokeSession(prismaSessionStore, token);
  cookieStore.delete(SESSION_COOKIE);
}

export function publicUser(user: AuthUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    persona: user.persona,
    createdAt: user.createdAt.toISOString(),
  };
}
