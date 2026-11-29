import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { hashPassword, verifyPassword, needsRehash, isLegacyHash } from "../../src/lib/services/crypto.ts";

function legacyHash(password: string, salt: string): string {
  return crypto.pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex");
}

test("hashPassword produces a salted scrypt hash that verifies", async () => {
  const h = await hashPassword("correct horse battery");
  assert.ok(h.startsWith("scrypt$"));
  assert.equal(await verifyPassword("correct horse battery", h), true);
  assert.equal(await verifyPassword("wrong password", h), false);
});

test("same password hashes differently (per-user salt)", async () => {
  const a = await hashPassword("same-password-1");
  const b = await hashPassword("same-password-1");
  assert.notEqual(a, b);
});

test("verifyPassword rejects empty and malformed input", async () => {
  assert.equal(await verifyPassword("", "scrypt$1$2$3$a$b"), false);
  assert.equal(await verifyPassword("x", ""), false);
  assert.equal(await verifyPassword("x", "scrypt$bad"), false);
  assert.equal(await verifyPassword("x", "scrypt$99999999999$8$1$YQ==$YQ=="), false);
});

test("legacy PBKDF2 hash verifies with the supplied salt and is flagged for rehash", async () => {
  const stored = legacyHash("old-password", "some-legacy-salt");
  assert.equal(isLegacyHash(stored), true);
  assert.equal(needsRehash(stored), true);
  assert.equal(await verifyPassword("old-password", stored, ["some-legacy-salt"]), true);
  assert.equal(await verifyPassword("old-password", stored, ["other-salt"]), false);
  assert.equal(await verifyPassword("wrong", stored, ["some-legacy-salt"]), false);
});

test("legacy hash cannot be verified without any configured salt (no hardcoded fallback)", async () => {
  const saved = { a: process.env.AUTH_SECRET, l: process.env.LEGACY_PASSWORD_SALT };
  delete process.env.AUTH_SECRET;
  delete process.env.LEGACY_PASSWORD_SALT;
  try {
    const stored = legacyHash("old-password", "startup_graveyard_salt_2026_due_diligence");
    assert.equal(await verifyPassword("old-password", stored), false);
  } finally {
    if (saved.a !== undefined) process.env.AUTH_SECRET = saved.a;
    if (saved.l !== undefined) process.env.LEGACY_PASSWORD_SALT = saved.l;
  }
});

test("legacy hash verifies via LEGACY_PASSWORD_SALT env, then a new hash does not need rehash", async () => {
  const saved = process.env.LEGACY_PASSWORD_SALT;
  process.env.LEGACY_PASSWORD_SALT = "env-legacy-salt";
  try {
    const stored = legacyHash("pw-for-legacy", "env-legacy-salt");
    assert.equal(await verifyPassword("pw-for-legacy", stored), true);
    const upgraded = await hashPassword("pw-for-legacy");
    assert.equal(needsRehash(upgraded), false);
    assert.equal(await verifyPassword("pw-for-legacy", upgraded), true);
  } finally {
    if (saved === undefined) delete process.env.LEGACY_PASSWORD_SALT;
    else process.env.LEGACY_PASSWORD_SALT = saved;
  }
});

test("weaker scrypt parameters need rehash", () => {
  assert.equal(needsRehash("scrypt$1024$8$1$YQ==$YQ=="), true);
});

test("source contains no hardcoded fallback salt", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../src/lib/services/crypto.ts", import.meta.url), "utf8");
  assert.equal(src.includes("startup_graveyard_salt"), false);
});
