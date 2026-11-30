import { errors } from "../api/errors.ts";

export const ROLES = ["FREE", "PREMIUM", "RESEARCHER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];
/** GUEST is never stored: it means "no valid session". */
export type Actor = Role | "GUEST";

export const PERMISSIONS = [
  "startups:read",
  "analysis:create",
  "analysis:read:own",
  "analysis:delete:own",
  "analysis:read:any",
  "audit:read",
  "users:manage",
  "intelligence:read",
  "intelligence:match",
  "intelligence:compare:own",
  "intelligence:history:own",
  "risk:read",
  "risk:write",
  "risk:explain",
  "risk:report",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const RISK_ALL: readonly Permission[] = ["risk:read", "risk:write", "risk:explain", "risk:report"];

/** Documented in docs/ARCHITECTURE.md. Keep both in sync. */
export const PERMISSION_MATRIX: Record<Actor, readonly Permission[]> = {
  GUEST: [],
  FREE: ["startups:read", "analysis:create", "analysis:read:own", "analysis:delete:own", "intelligence:read", "intelligence:match", "intelligence:compare:own", "intelligence:history:own", "risk:read", "risk:write"],
  PREMIUM: ["startups:read", "analysis:create", "analysis:read:own", "analysis:delete:own", "intelligence:read", "intelligence:match", "intelligence:compare:own", "intelligence:history:own", ...RISK_ALL],
  RESEARCHER: [
    "startups:read",
    "analysis:create",
    "analysis:read:own",
    "analysis:delete:own",
    "analysis:read:any",
    "intelligence:read", "intelligence:match", "intelligence:compare:own", "intelligence:history:own",
    ...RISK_ALL,
  ],
  ADMIN: [
    "startups:read",
    "analysis:create",
    "analysis:read:own",
    "analysis:delete:own",
    "analysis:read:any",
    "audit:read",
    "users:manage",
    "intelligence:read", "intelligence:match", "intelligence:compare:own", "intelligence:history:own",
    ...RISK_ALL,
  ],
};

export function can(actor: Actor, permission: Permission): boolean {
  return PERMISSION_MATRIX[actor].includes(permission);
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  persona: string | null;
  createdAt: Date;
}

/**
 * Throws 401 when there is no user, 403 when the user's role is not in `allowed`.
 * Returns the user so callers can use it directly.
 */
export function authorize(user: AuthUser | null, allowed?: readonly Role[]): AuthUser {
  if (!user) throw errors.unauthenticated();
  if (allowed && !allowed.includes(user.role)) throw errors.forbidden();
  return user;
}
