import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryRateLimiter } from "../../src/lib/rate-limit/index.ts";
import { enforceRateLimit, clientIp } from "../../src/lib/rate-limit/enforce.ts";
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
