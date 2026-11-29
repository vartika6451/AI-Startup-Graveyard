import crypto from "node:crypto";

/**
 * Password hashing with scrypt (memory-hard, per-hash random salt).
 * Stored format: scrypt$N$r$p$<salt b64>$<hash b64>
 *
 * Deviation from the plan: Argon2id needs a native dependency that could not
 * be installed in the build environment. scrypt ships with Node. The format is
 * versioned by its prefix so Argon2id hashes can be added later and the same
 * rehash-on-login path used (see docs/ARCHITECTURE.md, ADR-002).
 */

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;
const PREFIX = "scrypt";

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number, keyLen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keyLen, { N: n, r, p, maxmem: 128 * n * r * 2 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  if (!password) throw new Error("Password must not be empty");
  const salt = crypto.randomBytes(SALT_LEN);
  const key = await scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_LEN);
  return [PREFIX, SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("base64"), key.toString("base64")].join("$");
}

export function isLegacyHash(stored: string): boolean {
  return !stored.startsWith(`${PREFIX}$`);
}

/** True when the stored hash is legacy PBKDF2 or uses weaker scrypt parameters than current. */
export function needsRehash(stored: string): boolean {
  if (isLegacyHash(stored)) return true;
  const parts = stored.split("$");
  return Number(parts[1]) < SCRYPT_N || Number(parts[2]) < SCRYPT_R || Number(parts[3]) < SCRYPT_P;
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function verifyScrypt(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6) return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  // Refuse parameters that could exhaust memory if the column were tampered with.
  if (n < 2 || n > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = await scrypt(password, salt, n, r, p, expected.length);
    return safeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Legacy format: hex PBKDF2-SHA512, 1000 iterations, one shared salt. The old
 * code used AUTH_SECRET or a hardcoded fallback as that salt. The hardcoded
 * value is removed from the source. Operators who created accounts before this
 * change without AUTH_SECRET must supply the old value as LEGACY_PASSWORD_SALT
 * so those users can log in once and be rehashed.
 */
function legacySalts(): string[] {
  const salts: string[] = [];
  const authSecret = process.env.AUTH_SECRET;
  const legacy = process.env.LEGACY_PASSWORD_SALT;
  if (legacy) salts.push(legacy);
  if (authSecret) salts.push(authSecret);
  return salts;
}

function verifyLegacy(password: string, stored: string, salts: string[]): boolean {
  const expected = Buffer.from(stored, "hex");
  if (expected.length === 0) return false;
  for (const salt of salts) {
    const actual = crypto.pbkdf2Sync(password, salt, 1000, 64, "sha512");
    if (safeEqual(actual, expected)) return true;
  }
  return false;
}

export async function verifyPassword(password: string, stored: string, legacySaltsOverride?: string[]): Promise<boolean> {
  if (!password || !stored) return false;
  if (isLegacyHash(stored)) {
    return verifyLegacy(password, stored, legacySaltsOverride ?? legacySalts());
  }
  return verifyScrypt(password, stored);
}

/** Spends comparable time to a real verification so unknown emails are not distinguishable by latency. */
export async function burnPasswordCheck(password: string): Promise<void> {
  await hashPassword(password || "x");
}
