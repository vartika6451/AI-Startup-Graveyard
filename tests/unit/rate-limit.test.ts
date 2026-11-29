import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryRateLimiter } from "../../src/lib/rate-limit/index.ts";
import { assertNotRateLimited, enforceRateLimit, clientIp } from "../../src/lib/rate-limit/enforce.ts";
import { ApiError } from "../../src/lib/api/errors.ts";

const rule = { limit: 3, windowMs: 1000 };

test("allows up to the limit then blocks", async () => {
  const l = new MemoryRateLimiter();
  for (let i = 0; i < 3; i++) assert.equal((await l.check("k", rule, 1000 + i)).allowed, true);
  const blocked = await l.check("k", rule, 1500);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
});

test("window slides: old hits expire", async () => {
  const l = new MemoryRateLimiter();
  await l.check("k", rule, 1000);
  await l.check("k", rule, 1100);
  await l.check("k", rule, 1200);
  assert.equal((await l.check("k", rule, 1300)).allowed, false);
  assert.equal((await l.check("k", rule, 2050)).allowed, true);
});

test("keys are independent", async () => {
  const l = new MemoryRateLimiter();
  for (let i = 0; i < 3; i++) await l.check("a", rule, 1000);
  assert.equal((await l.check("a", rule, 1001)).allowed, false);
  assert.equal((await l.check("b", rule, 1001)).allowed, true);
});

test("blocked attempts do not extend the lockout", async () => {
  const l = new MemoryRateLimiter();
  for (let i = 0; i < 3; i++) await l.check("k", rule, 1000);
  for (let i = 0; i < 10; i++) await l.check("k", rule, 1500);
  assert.equal((await l.check("k", rule, 2001)).allowed, true);
});

test("memory is bounded by maxKeys", async () => {
  const l = new MemoryRateLimiter(5);
  for (let i = 0; i < 50; i++) await l.check(`k${i}`, rule, 1000);
  assert.ok((l as unknown as { hits: Map<string, number[]> }).hits.size <= 5);
});

test("LRU eviction keeps recently used counters", async () => {
  const l = new MemoryRateLimiter(3);
  const r = { limit: 1, windowMs: 100000 };
  await l.check("victim", r, 1000); // now at its limit
  for (let i = 0; i < 20; i++) {
    await l.check("victim", r, 1001 + i); // still being hit, stays most recent
    await l.check(`spoof${i}`, r, 1001 + i);
  }
  assert.equal((await l.check("victim", r, 2000)).allowed, false);
});

test("peek does not count and reset clears", async () => {
  const l = new MemoryRateLimiter();
  for (let i = 0; i < 10; i++) assert.equal((await l.peek("k", rule, 1000)).allowed, true);
  for (let i = 0; i < 3; i++) await l.check("k", rule, 1000);
  assert.equal((await l.peek("k", rule, 1001)).allowed, false);
  await l.reset("k");
  assert.equal((await l.peek("k", rule, 1001)).allowed, true);
});

test("failure-only login limit: successes never lock out, other IPs are unaffected", async () => {
  const l = new MemoryRateLimiter();
  const failRule = { limit: 5, windowMs: 1000 };
  // Successful logins never call check, so peek always allows.
  for (let i = 0; i < 20; i++) await assertNotRateLimited("login:fail:v@x.com:1.1.1.1", failRule, l);
  // Attacker fails from their own IP; the victim's key (different IP) is untouched.
  for (let i = 0; i < 5; i++) await enforceRateLimit("login:fail:v@x.com:9.9.9.9", failRule, l);
  await assert.rejects(() => assertNotRateLimited("login:fail:v@x.com:9.9.9.9", failRule, l));
  await assertNotRateLimited("login:fail:v@x.com:1.1.1.1", failRule, l);
});

test("enforceRateLimit throws 429 with Retry-After", async () => {
  const l = new MemoryRateLimiter();
  await enforceRateLimit("x", { limit: 1, windowMs: 60000 }, l);
  await assert.rejects(
    () => enforceRateLimit("x", { limit: 1, windowMs: 60000 }, l),
    (e: unknown) => e instanceof ApiError && e.status === 429 && "Retry-After" in e.headers,
  );
});

test("clientIp takes the first forwarded address", () => {
  const req = new Request("http://localhost/", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } });
  assert.equal(clientIp(req), "1.2.3.4");
  assert.equal(clientIp(new Request("http://localhost/")), "unknown");
});
