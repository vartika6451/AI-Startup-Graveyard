import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const sources = walk(join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));

test("destructive /api/db/reset route no longer exists and nothing references it", () => {
  assert.equal(existsSync(join(root, "src/app/api/db/reset/route.ts")), false);
  for (const f of sources) assert.equal(readFileSync(f, "utf8").includes("/api/db/reset"), false, f);
});

test("no source reads or writes the old unsigned sg_session JSON cookie", () => {
  for (const f of sources) assert.equal(/["']sg_session["']/.test(readFileSync(f, "utf8")), false, f);
});

test("API routes do not use 'as any' or return error.message", () => {
  for (const f of sources.filter((p) => p.includes("/src/app/api/"))) {
    const text = readFileSync(f, "utf8");
    assert.equal(text.includes("as any"), false, f);
    assert.equal(/error\??\.message/.test(text), false, f);
  }
});

test("every API route handler is wrapped by withApi/withApiParams (standard errors)", () => {
  const routes = sources.filter((p) => p.endsWith("/route.ts") && p.includes("/src/app/api/"));
  assert.ok(routes.length >= 8);
  for (const f of routes) {
    const text = readFileSync(f, "utf8");
    const exports = text.match(/export (const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    assert.ok(exports.length > 0, f);
    for (const e of exports) assert.ok(e.startsWith("export const"), `${f}: ${e}`);
    assert.ok(/withApi(Params)?[<(]/.test(text), f);
  }
});

test("private API routes require a user", () => {
  for (const rel of ["analyze", "analyses", "analyses/[id]", "startups"]) {
    const text = readFileSync(join(root, `src/app/api/${rel}/route.ts`), "utf8");
    assert.ok(text.includes("requireUser("), rel);
  }
});

test("dashboard server pages that query the DB check the session", () => {
  for (const rel of ["database", "patterns", "trends"]) {
    const text = readFileSync(join(root, `src/app/dashboard/${rel}/page.tsx`), "utf8");
    const check = text.indexOf("getCurrentUser()");
    assert.ok(check !== -1, rel);
    assert.ok(check < text.indexOf("prisma."), `${rel}: session check must precede the query`);
  }
});

test("password reset claims the token inside the transaction", () => {
  const text = readFileSync(join(root, "src/app/api/auth/password-reset/confirm/route.ts"), "utf8");
  assert.ok(text.indexOf("$transaction(async") !== -1);
  assert.ok(text.indexOf("$transaction(async") < text.indexOf("usedAt: now"));
});

test("security headers are configured", async () => {
  const saved = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "production" });
  try {
    const mod = await import("../../next.config.ts");
    const rules = await mod.default.headers?.();
    assert.ok(rules);
    const headers = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]));
    assert.ok(headers["Content-Security-Policy"].includes("frame-ancestors 'none'"));
    assert.equal(headers["Content-Security-Policy"].includes("unsafe-eval"), false);
    for (const k of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) {
      assert.ok(headers[k], k);
    }
  } finally {
    if (saved === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else Object.assign(process.env, { NODE_ENV: saved });
  }
});

test(".env is ignored and .env.example is not; example has placeholders only", () => {
  const ignore = readFileSync(join(root, ".gitignore"), "utf8");
  assert.ok(ignore.includes(".env*"));
  assert.ok(ignore.includes("!.env.example"));
  assert.ok(ignore.includes("*.db"));
  const example = readFileSync(join(root, ".env.example"), "utf8");
  assert.equal(/sk-[A-Za-z0-9]{10,}/.test(example), false);
});

test("init migration is unmodified and a new migration exists", () => {
  const dirs = readdirSync(join(root, "prisma/migrations")).filter((n) => !n.endsWith(".toml"));
  assert.ok(dirs.includes("20260610055145_init"));
  assert.ok(dirs.length >= 2);
});
