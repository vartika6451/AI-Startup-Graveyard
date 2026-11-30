import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { RULES } from "../../src/lib/rate-limit/index.ts";
import { PERMISSIONS } from "../../src/lib/auth/rbac.ts";

// Static checks. They read source text only: they prove the pattern is present, not that the
// routes compile or behave correctly at runtime (no Next.js or Prisma in the sandbox).

const root = new URL("../../", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

interface RouteSpec {
  file: string;
  methods: Array<"GET" | "POST" | "PATCH">;
  permissions: string[];
  rules: Array<keyof typeof RULES>;
  schema: RegExp;
}

const ROUTES: RouteSpec[] = [
  { file: "src/app/api/risk-assessments/route.ts", methods: ["GET", "POST"], permissions: ["risk:read", "risk:write"], rules: ["riskRead", "riskCreate", "riskCreateFree"], schema: /riskListQuerySchema\.parse[\s\S]*riskCreateSchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/route.ts", methods: ["GET"], permissions: ["risk:read"], rules: ["riskRead"], schema: /idParamSchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/signals/route.ts", methods: ["GET"], permissions: ["risk:read"], rules: ["riskRead"], schema: /idParamSchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/scenarios/route.ts", methods: ["GET", "POST"], permissions: ["risk:read", "risk:write"], rules: ["riskRead", "riskScenario"], schema: /scenarioCreateSchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/history/route.ts", methods: ["GET"], permissions: ["risk:read"], rules: ["riskRead"], schema: /historyQuerySchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/report/route.ts", methods: ["POST"], permissions: ["risk:report"], rules: ["riskReport"], schema: /idParamSchema\.parse/ },
  { file: "src/app/api/risk-assessments/[id]/explain/route.ts", methods: ["POST"], permissions: ["risk:explain"], rules: ["riskExplain"], schema: /explainRequestSchema\.parse/ },
  { file: "src/app/api/risk-signals/[id]/route.ts", methods: ["PATCH"], permissions: ["risk:write"], rules: ["riskSignalWrite"], schema: /signalPatchSchema\.parse/ },
  { file: "src/app/api/startups/[id]/risks/route.ts", methods: ["GET"], permissions: ["risk:read"], rules: ["riskRead"], schema: /idParamSchema\.parse/ },
];

test("there are at least 9 risk routes and each exports only wrapped handlers", () => {
  assert.ok(ROUTES.length >= 9);
  for (const r of ROUTES) {
    assert.ok(existsSync(join(root, r.file)), r.file);
    const text = read(r.file);
    for (const m of r.methods) assert.match(text, new RegExp(`export const ${m} = withApi(Params)?[<(]`), `${r.file} ${m}`);
    const exported = text.match(/export (const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    assert.equal(exported.length, r.methods.length, r.file);
  }
});

test("each route authenticates, authorizes, rate limits and validates, in that order", () => {
  for (const r of ROUTES) {
    const text = read(r.file);
    assert.ok(text.includes("requireUser()"), `${r.file}: requireUser`);
    for (const p of r.permissions) {
      assert.ok(text.includes(`requirePermission(user, "${p}")`), `${r.file}: ${p}`);
      assert.ok((PERMISSIONS as readonly string[]).includes(p), p);
    }
    assert.ok(text.includes("enforceRateLimit("), `${r.file}: enforceRateLimit`);
    for (const rule of r.rules) assert.ok(text.includes(`RULES.${String(rule)}`), `${r.file}: RULES.${String(rule)}`);
    assert.ok(r.schema.test(text), `${r.file}: schema`);
    assert.ok(text.indexOf("requireUser()") < text.indexOf("requirePermission("), r.file);
    assert.ok(text.indexOf("requirePermission(") < text.indexOf("enforceRateLimit("), r.file);
    assert.ok(text.indexOf("enforceRateLimit(") < text.indexOf(".parse("), `${r.file}: validate after limiter`);
  }
});

test("every handler is its own guarded unit: count of guards equals count of handlers", () => {
  for (const r of ROUTES) {
    const text = read(r.file);
    const n = r.methods.length;
    assert.equal((text.match(/requireUser\(\)/g) ?? []).length, n, `${r.file}: requireUser per handler`);
    assert.equal((text.match(/requirePermission\(user,/g) ?? []).length, n, `${r.file}: requirePermission per handler`);
    assert.equal((text.match(/enforceRateLimit\(/g) ?? []).length, n, `${r.file}: enforceRateLimit per handler`);
  }
});

test("mutations check Origin first and bound the JSON body", () => {
  for (const r of ROUTES) {
    const text = read(r.file);
    const mutating = r.methods.filter((m) => m !== "GET").length;
    assert.equal((text.match(/assertSameOrigin\(request\)/g) ?? []).length, mutating, `${r.file}: assertSameOrigin per mutating handler`);
    if (mutating > 0) assert.ok(text.indexOf("assertSameOrigin(request)") < text.indexOf("requireUser()") || r.methods[0] === "GET", r.file);
    if (r.methods.includes("POST") && !r.file.endsWith("/report/route.ts")) assert.ok(text.includes("readJsonBody(request, RISK_BODY_MAX_BYTES)"), `${r.file}: bounded body`);
  }
  for (const r of ROUTES.filter((x) => !x.methods.includes("GET"))) {
    const text = read(r.file);
    assert.ok(text.indexOf("assertSameOrigin(request)") < text.indexOf("requireUser()"), r.file);
  }
});

test("user id comes from the session, never from the request", () => {
  for (const r of ROUTES) {
    const text = read(r.file);
    assert.ok(text.includes("user.id"), r.file);
    assert.equal(/searchParams\.get\(["'](userId|ownerId)["']\)|body\.(userId|ownerId)|params\.(userId|ownerId)/.test(text), false, r.file);
  }
  const schemas = read("src/lib/validation/risk-schemas.ts");
  assert.equal(/userId|ownerId|weights|thresholds|score/i.test(schemas.replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

test("state changes are audited, and errors never expose messages", () => {
  for (const [f, a] of [
    ["src/app/api/risk-assessments/route.ts", "risk.assessment.create"],
    ["src/app/api/risk-assessments/[id]/scenarios/route.ts", "risk.scenario.create"],
    ["src/app/api/risk-assessments/[id]/report/route.ts", "risk.report.create"],
    ["src/app/api/risk-assessments/[id]/explain/route.ts", "risk.explain"],
    ["src/app/api/risk-signals/[id]/route.ts", "risk.signal.update"],
  ] as const) assert.ok(read(f).includes(`"${a}"`), a);
  for (const r of ROUTES) assert.equal(/error\??\.message|as any/.test(read(r.file)), false, r.file);
});

test("report route sends a fixed file name, nosniff and no-store", () => {
  const t = read("src/app/api/risk-assessments/[id]/report/route.ts");
  assert.match(t, /"Content-Type": "application\/pdf"/);
  assert.match(t, /filename="risk-report\.pdf"/);
  assert.match(t, /nosniff/);
  assert.match(t, /private, no-store/);
});

test("every Prisma read, update and count in the risk adapters is scoped by ownerId", () => {
  const text = read("src/lib/risk-server/assessment-repo.ts");
  const calls = [...text.matchAll(/(?:prisma|tx)\.risk\w+\.(findFirst|findMany|updateMany|count|deleteMany)\(/g)];
  assert.ok(calls.length >= 8);
  for (const m of calls) {
    const rest = text.slice(m.index!, m.index! + 220);
    assert.ok(/where: \{[^\n]*ownerId/.test(rest), `unscoped query: ${rest.split("\n").slice(0, 3).join(" ")}`);
  }
  assert.equal(/\.(findUnique|update|delete)\(/.test(text), false, "single-row update/delete by id alone is not owner scoped");
  // The only raw SQL is a parameterized advisory lock taken as a tagged template. No string-built or unsafe raw calls.
  assert.equal(/\$queryRaw|\$executeRawUnsafe|\$queryRawUnsafe/.test(text), false);
  const raws = [...text.matchAll(/\$executeRaw`([^`]*)/g)].map((m) => m[1]);
  assert.ok(raws.length > 0 && raws.every((r) => r.startsWith("SELECT pg_advisory_xact_lock(hashtext(")), "unexpected raw SQL");
});

test("pure risk code never imports Prisma, the DB or the server composition roots", () => {
  for (const f of walk(join(root, "src/lib/risk")).filter((p) => p.endsWith(".ts"))) {
    const t = readFileSync(f, "utf8");
    assert.equal(/@prisma|@\/lib\/db|risk-server|intelligence-server/.test(t), false, f);
    assert.equal(/\bsk-[A-Za-z0-9]{10,}|api\.openai\.com|api\.anthropic\.com/.test(t), false, f);
    assert.equal(/dangerouslySetInnerHTML/.test(t), false, f);
  }
});

test("rate limits exist, are bounded, and FREE create is stricter than paid create", () => {
  for (const k of ["riskCreate", "riskCreateFree", "riskRead", "riskScenario", "riskExplain", "riskReport", "riskSignalWrite"] as const) {
    assert.ok(RULES[k].limit > 0 && RULES[k].limit <= 200, k);
  }
  assert.ok(RULES.riskCreateFree.limit < RULES.riskCreate.limit);
  assert.ok(RULES.riskExplain.limit <= 10 && RULES.riskReport.limit <= 10);
});

test("permissions used are documented in ARCHITECTURE.md", () => {
  const doc = read("docs/ARCHITECTURE.md");
  for (const p of ["risk:read", "risk:write", "risk:explain", "risk:report"]) assert.ok(doc.includes(`| ${p} |`), p);
});

test("env example documents the LLM settings as disabled placeholders", () => {
  const ex = read(".env.example");
  assert.match(ex, /^RISK_LLM_PROVIDER="none"/m);
  for (const k of ["RISK_LLM_API_KEY", "RISK_LLM_BASE_URL", "RISK_LLM_MODEL", "RISK_LLM_ALLOWED_HOSTS"]) assert.match(ex, new RegExp(`^${k}=""$`, "m"), k);
});
