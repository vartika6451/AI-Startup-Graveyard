export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/** Interface so a shared store (e.g. Redis) can replace the in-memory limiter. */
export interface RateLimiter {
  check(key: string, rule: RateLimitRule, now?: number): Promise<RateLimitResult>;
  /** Reports whether a hit would be allowed, without recording one. */
  peek(key: string, rule: RateLimitRule, now?: number): Promise<RateLimitResult>;
  /** Forgets the counter for a key (e.g. after a successful login). */
  reset(key: string): Promise<void>;
}

/**
 * In-memory sliding-window log. State is per process: with several server
 * instances or serverless invocations each has its own counters. Documented as
 * a residual risk in SECURITY.md.
 */
export class MemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  private maxKeys: number;

  constructor(maxKeys = 10000) {
    this.maxKeys = maxKeys;
  }

  async check(key: string, rule: RateLimitRule, now: number = Date.now()): Promise<RateLimitResult> {
    const windowStart = now - rule.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > windowStart);
    // Re-insert so Map order is least recently used first (see prune).
    this.hits.delete(key);

    if (recent.length >= rule.limit) {
      this.hits.set(key, recent);
      const retryAfterMs = recent[0] + rule.windowMs - now;
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }

    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.prune(windowStart);
    return { allowed: true, remaining: rule.limit - recent.length, retryAfterSec: 0 };
  }

  async peek(key: string, rule: RateLimitRule, now: number = Date.now()): Promise<RateLimitResult> {
    const windowStart = now - rule.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > windowStart);
    if (recent.length >= rule.limit) {
      const retryAfterMs = recent[0] + rule.windowMs - now;
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    return { allowed: true, remaining: rule.limit - recent.length, retryAfterSec: 0 };
  }

  async reset(key: string): Promise<void> {
    this.hits.delete(key);
  }

  private prune(windowStart: number): void {
    for (const [key, times] of this.hits) {
      if (times.length === 0 || times[times.length - 1] <= windowStart) this.hits.delete(key);
    }
    // Still over the cap (many active keys): drop the least recently used entries,
    // so counters that are being hit (an attacker's or a victim's) outlive idle ones.
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next();
      if (oldest.done) break;
      this.hits.delete(oldest.value);
    }
  }
}

const globalForLimiter = globalThis as unknown as { __sgRateLimiter?: RateLimiter };

export function getRateLimiter(): RateLimiter {
  if (!globalForLimiter.__sgRateLimiter) globalForLimiter.__sgRateLimiter = new MemoryRateLimiter();
  return globalForLimiter.__sgRateLimiter;
}

export const RULES = {
  loginIp: { limit: 20, windowMs: 15 * 60 * 1000 },
  loginFail: { limit: 5, windowMs: 15 * 60 * 1000 },
  signupIp: { limit: 5, windowMs: 60 * 60 * 1000 },
  analyzeUser: { limit: 10, windowMs: 60 * 1000 },
  resetIp: { limit: 5, windowMs: 60 * 60 * 1000 },
  resetEmail: { limit: 3, windowMs: 60 * 60 * 1000 },
  resetConfirmIp: { limit: 10, windowMs: 60 * 60 * 1000 },
  // Startup Intelligence Engine (per user, per minute unless noted)
  startupsList: { limit: 120, windowMs: 60 * 1000 },
  startupDetail: { limit: 120, windowMs: 60 * 1000 },
  intelSearch: { limit: 60, windowMs: 60 * 1000 },
  intelSuggest: { limit: 120, windowMs: 60 * 1000 },
  intelMatch: { limit: 10, windowMs: 60 * 1000 },
  intelCompetitors: { limit: 20, windowMs: 60 * 1000 },
  intelCompare: { limit: 30, windowMs: 60 * 1000 },
  intelComparisonsRead: { limit: 120, windowMs: 60 * 1000 },
  intelComparisonsWrite: { limit: 30, windowMs: 60 * 1000 },
  intelHistory: { limit: 60, windowMs: 60 * 1000 },
  intelExport: { limit: 20, windowMs: 60 * 1000 },
  // Predictive Risk Engine (per user, per minute). riskCreateFree is the stricter FREE tier limit.
  riskCreate: { limit: 10, windowMs: 60 * 1000 },
  riskCreateFree: { limit: 3, windowMs: 60 * 1000 },
  riskRead: { limit: 120, windowMs: 60 * 1000 },
  riskScenario: { limit: 20, windowMs: 60 * 1000 },
  riskExplain: { limit: 10, windowMs: 60 * 1000 },
  riskReport: { limit: 10, windowMs: 60 * 1000 },
  riskSignalWrite: { limit: 60, windowMs: 60 * 1000 },
} satisfies Record<string, RateLimitRule>;
