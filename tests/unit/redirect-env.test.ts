import { test } from "node:test";
import assert from "node:assert/strict";
import { safeRedirectPath } from "../../src/lib/auth/redirect.ts";
import { parseEnv } from "../../src/lib/env.ts";

test("safeRedirectPath allows same-origin paths only", () => {
  assert.equal(safeRedirectPath("/dashboard/saved?x=1"), "/dashboard/saved?x=1");
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "evil", "/a\nb", "", null, undefined]) {
    assert.equal(safeRedirectPath(bad), "/dashboard", String(bad));
  }
});

test("parseEnv requires DATABASE_URL, accepts a short AUTH_SECRET, and does not echo values", () => {
  assert.throws(() => parseEnv({}), /DATABASE_URL/);
  assert.throws(() => parseEnv({ DATABASE_URL: "", AUTH_SECRET: "short-secret-value" }), (e: unknown) => {
    return e instanceof Error && e.message.includes("DATABASE_URL") && !e.message.includes("short-secret-value");
  });
  // AUTH_SECRET is only a legacy salt: existing short values must not break the app.
  assert.equal(parseEnv({ DATABASE_URL: "postgres://u:p@h/db", AUTH_SECRET: "mysecret" }).AUTH_SECRET, "mysecret");
  const env = parseEnv({ DATABASE_URL: "postgres://u:p@h/db", AUTH_SECRET: "", OPENAI_API_KEY: "" });
  assert.equal(env.AUTH_SECRET, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
});
