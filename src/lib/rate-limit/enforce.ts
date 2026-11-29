import { errors } from "../api/errors.ts";
import { getRateLimiter } from "./index.ts";
import type { RateLimitRule, RateLimiter } from "./index.ts";

/**
 * Best-effort client IP. X-Forwarded-For is only trustworthy behind a proxy
 * that overwrites it (Vercel and most hosts do). Without such a proxy a client
 * can spoof it, which is why login is also limited per email.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = request.headers.get("x-real-ip");
  return real ? real.slice(0, 64) : "unknown";
}

export async function enforceRateLimit(
  key: string,
  rule: RateLimitRule,
  limiter: RateLimiter = getRateLimiter(),
): Promise<void> {
  const res = await limiter.check(key, rule);
  if (!res.allowed) throw errors.rateLimited(res.retryAfterSec);
}
