/**
 * Small, pure helpers shared by the intelligence route handlers. Kept free of Prisma and
 * Next.js imports so they run under node:test.
 */
import { errors } from "../api/errors.ts";
import { can } from "../auth/rbac.ts";
import type { AuthUser, Permission } from "../auth/rbac.ts";
import { ServiceError } from "./services/errors.ts";
import type { StartupRecord } from "./types.ts";

/** 403 unless the user's role holds the permission (see PERMISSION_MATRIX). */
export function requirePermission(user: Pick<AuthUser, "role">, permission: Permission): void {
  if (!can(user.role, permission)) throw errors.forbidden();
}

/** Maps service errors to API errors. NOT_FOUND is 404 for missing and for not-owned alike. */
export async function mapped<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.code === "NOT_FOUND") throw errors.notFound();
      throw errors.badRequest(error.message);
    }
    throw error;
  }
}

/**
 * Defence in depth for state changing requests. Session cookies are SameSite=Lax, which
 * already withholds them from cross-site POSTs. When an Origin header is present it must
 * name this host. Requests without Origin (non-browser clients) are allowed: they cannot
 * ride a victim's cookies.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (origin === null) return;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw errors.forbidden();
  }
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(request.url).host.toLowerCase());
  } catch {
    // ignore: request.url is always absolute in Next.js
  }
  for (const h of ["host", "x-forwarded-host"]) {
    const v = request.headers.get(h);
    if (v) allowed.add(v.split(",")[0].trim().toLowerCase());
  }
  if (!allowed.has(originHost)) throw errors.forbidden();
}

const MAX_QUERY_KEYS = 20;

/** First value of each query parameter; empty strings become undefined. Bounded. */
export function queryObject(url: string): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  let n = 0;
  for (const [k, v] of new URL(url).searchParams) {
    if (n >= MAX_QUERY_KEYS) break;
    if (k in out) continue;
    out[k] = v === "" ? undefined : v;
    n += 1;
  }
  return out;
}

/** JSON response that shared caches must not store (all intelligence data is per user session). */
export function privateJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  return Response.json(body, { ...init, headers });
}

/** Explicit public projection of a record. Missing values stay null (UI shows "Unavailable"). */
export function publicStartup(r: StartupRecord): Record<string, unknown> {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    industry: r.industry ?? null,
    businessModel: r.businessModel ?? null,
    businessModelType: r.businessModelType ?? null,
    revenueModel: r.revenueModel ?? null,
    targetAudience: r.targetAudience ?? null,
    country: r.country ?? null,
    fundingStage: r.fundingStage ?? null,
    fundingRaised: r.fundingRaised ?? null,
    foundedYear: r.foundedYear ?? null,
    closedYear: r.closedYear ?? null,
    website: r.website ?? null,
    status: r.status ?? null,
    outcome: r.outcome ?? "UNKNOWN",
    verificationStatus: r.verificationStatus ?? "UNVERIFIED",
    sourceCount: r.sourceCount ?? 0,
    aliases: r.aliases ?? [],
  };
}
