import { test } from "node:test";
import assert from "node:assert/strict";
import { issueSession, validateSession, revokeSession, revokeAllSessions, hashToken } from "../../src/lib/auth/session.ts";
import { SESSION_TTL_MS } from "../../src/lib/auth/constants.ts";
import { MemorySessionStore, makeUser } from "./helpers.ts";

const meta = { userAgent: null, ip: null };

function setup() {
  const store = new MemorySessionStore();
  const user = makeUser();
  store.addUser(user);
  return { store, user };
}

test("issued token is opaque, 7 day expiry, and only its hash is stored", async () => {
  const { store, user } = setup();
  const now = new Date("2026-03-01T00:00:00Z");
  const { token, expiresAt } = await issueSession(store, user.id, meta, now);
  assert.equal(expiresAt.getTime() - now.getTime(), 7 * 24 * 60 * 60 * 1000);
  assert.equal(SESSION_TTL_MS, 7 * 24 * 60 * 60 * 1000);
  assert.ok(token.length >= 43);
  assert.equal(store.rows.has(token), false);
  assert.equal(store.rows.has(hashToken(token)), true);
});

test("valid session resolves to the user", async () => {
  const { store, user } = setup();
  const { token } = await issueSession(store, user.id, meta);
  const resolved = await validateSession(store, token);
  assert.equal(resolved?.id, user.id);
});

test("forged or unknown tokens are rejected, including the old JSON cookie format", async () => {
  const { store, user } = setup();
  await issueSession(store, user.id, meta);
  assert.equal(await validateSession(store, "not-a-real-token"), null);
  assert.equal(await validateSession(store, JSON.stringify({ id: user.id, role: "ADMIN" })), null);
  assert.equal(await validateSession(store, ""), null);
  assert.equal(await validateSession(store, undefined), null);
  assert.equal(await validateSession(store, "x".repeat(1000)), null);
});

test("expired session is rejected", async () => {
  const { store, user } = setup();
  const issuedAt = new Date("2026-03-01T00:00:00Z");
  const { token } = await issueSession(store, user.id, meta, issuedAt);
  const justBefore = new Date(issuedAt.getTime() + SESSION_TTL_MS - 1000);
  const atExpiry = new Date(issuedAt.getTime() + SESSION_TTL_MS);
  assert.ok(await validateSession(store, token, justBefore));
  assert.equal(await validateSession(store, token, atExpiry), null);
});

test("revoked session is rejected and other sessions survive single revoke", async () => {
  const { store, user } = setup();
  const a = await issueSession(store, user.id, meta);
  const b = await issueSession(store, user.id, meta);
  await revokeSession(store, a.token);
  assert.equal(await validateSession(store, a.token), null);
  assert.ok(await validateSession(store, b.token));
});

test("revoke all signs the user out everywhere", async () => {
  const { store, user } = setup();
  const a = await issueSession(store, user.id, meta);
  const b = await issueSession(store, user.id, meta);
  await revokeAllSessions(store, user.id);
  assert.equal(await validateSession(store, a.token), null);
  assert.equal(await validateSession(store, b.token), null);
});
