import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { RULES } from "../../src/lib/rate-limit/index.ts";
import { PERMISSIONS } from "../../src/lib/auth/rbac.ts";

// Static checks. These read source text only: they prove the pattern is present, not that
// the routes compile or behave correctly at runtime (no Next.js or Prisma in the sandbox).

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
  methods: Array<"GET" | "POST" | "DELETE">;
  rule: keyof typeof RULES;
  /** A schema that validates input (query, body or params). */
  schema: RegExp;
  writes?: boolean;
}

const ROUTES: RouteSpec[] = [
  { file: "src/app/api/startups/route.ts", methods: ["GET"], rule: "startupsList", schema: /startupsListQuerySchema\.parse/ },
  { file: "src/app/api/startups/search/route.ts", methods: ["GET"], rule: "intelSearch", schema: /searchQuerySchema\.parse/ },
  { file: "src/app/api/startups/[id]/route.ts", methods: ["GET"], rule: "startupDetail", schema: /idParamSchema\.parse/ },
  { file: "src/app/api/intelligence/match/route.ts", methods: ["POST"], rule: "intelMatch", schema: /matchRequestSchema\.parse/, writes: true },
  { file: "src/app/api/intelligence/competitors/route.ts", methods: ["POST"], rule: "intelCompetitors", schema: /competitorsRequestSchema\.parse/, writes: true },
  { file: "src/app/api/intelligence/compare/route.ts", methods: ["POST"], rule: "intelCompare", schema: /compareRequestSchema\.parse/, writes: true },
  { file: "src/app/api/intelligence/comparisons/route.ts", methods: ["GET"], rule: "intelComparisonsRead", schema: /historyQuerySchema\.parse/ },
  { file: "src/app/api/intelligence/comparisons/[id]/route.ts", methods: ["GET", "DELETE"], rule: "intelComparisonsRead", schema: /idParamSchema\.parse/, writes: true },
  { file: "src/app/api/intelligence/history/route.ts", methods: ["GET"], rule: "intelHistory", schema: /historyQuerySchema\.parse/ },
  { file: "src/app/api/intelligence/suggestions/route.ts", methods: ["GET"], rule: "intelSuggest", schema: /suggestionsQuerySchema\.parse/ },
  { file: "src/app/api/intelligence/export/route.ts", methods: ["GET"], rule: "intelExport", schema: /exportQuerySchema\.parse/ },
];

test("every listed intelligence route exists and exports only wrapped handlers", () => {
  for (const r of ROUTES) {
    assert.ok(existsSync(join(root, r.file)), r.file);
    const text = read(r.file);
    for (const m of r.methods) assert.match(text, new RegExp(`export const ${m} = withApi(Params)?[<(]`), `${r.file} ${m}`);
    const exported = text.match(/export (const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    assert.equal(exported.length, r.methods.length, r.file);
  }
});

test("each route authenticates, authorizes, rate limits and validates input", () => {
  for (const r of ROUTES) {
    const text = read(r.file);
    assert.ok(text.includes("requireUser()"), `${r.file}: requireUser`);
    assert.ok(/requirePermission\(user, "(startups|intelligence):/.test(text), `${r.file}: requirePermission`);
    assert.ok(text.includes("enforceRateLimit("), `${r.file}: enforceRateLimit`);
    assert.ok(text.includes(`RULES.${String(r.rule)}`), `${r.file}: RULES.${String(r.rule)}`);
    assert.ok(r.schema.test(text), `${r.file}: schema`);
    // Authentication must come before the rate limiter and any data access.
    assert.ok(text.indexOf("requireUser()") < text.indexOf("enforceRateLimit("), r.file);
  }
});

test("a rate limit rule exists for every new route and every limit is bounded", () => {
  for (const r of ROUTES) {
    const rule = RULES[r.rule];
    assert.ok(rule, String(r.rule));
    assert.ok(rule.limit > 0 && rule.limit <= 200, String(r.rule));
    assert.ok(rule.windowMs >= 1000, String(r.rule));
  }
  // The expensive endpoint is the strictest.
  assert.ok(RULES.intelMatch.limit <= 10);
});

test("state changing routes and bodies: same-origin check, bounded JSON body, no raw request user ids", () => {
  for (const r of ROUTES.filter((x) => x.methods.includes("POST") || x.methods.includes("DELETE"))) {
    const text = read(r.file);
    assert.ok(text.includes("assertSameOrigin(request)"), `${r.file}: assertSameOrigin`);
    if (r.methods.includes("POST")) assert.ok(text.includes("readJsonBody(request)"), `${r.file}: readJsonBody`);
  }
});

test("user scoped routes take the user id from the session, never from the request", () => {
  for (const f of ["comparisons/route.ts", "comparisons/[id]/route.ts", "history/route.ts", "export/route.ts", "compare/route.ts"]) {
    const text = read(`src/app/api/intelligence/${f}`);
    assert.ok(text.includes("user.id"), f);
    assert.equal(/searchParams\.get\(["']userId["']\)|body\.userId|params\.userId/.test(text), false, f);
  }
  for (const f of ["src/lib/validation/intelligence-schemas.ts"]) assert.equal(/userId/.test(read(f)), false);
});

test("state changes are audited", () => {
  assert.ok(read("src/app/api/intelligence/compare/route.ts").includes('"comparison.create"'));
  assert.ok(read("src/app/api/intelligence/comparisons/[id]/route.ts").includes('"comparison.delete"'));
});

test("permissions used by the routes exist and are documented in ARCHITECTURE.md", () => {
  const doc = read("docs/ARCHITECTURE.md");
  const used = new Set<string>();
  for (const r of ROUTES) for (const m of read(r.file).matchAll(/requirePermission\(user, "([^"]+)"\)/g)) used.add(m[1]);
  assert.ok(used.size >= 4);
  for (const p of used) {
    assert.ok((PERMISSIONS as readonly string[]).includes(p), p);
    assert.ok(doc.includes(`| ${p} |`), `${p} missing from docs/ARCHITECTURE.md`);
  }
});

test("no SQL string building anywhere in src; raw SQL only through Prisma.sql", () => {
  const files = walk(join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.equal(/\$queryRawUnsafe|\$executeRawUnsafe/.test(text), false, f);
    if (/\$queryRaw|\$executeRaw/.test(text)) {
      assert.ok(/\$queryRaw(<[\s\S]*?>)?\(Prisma\.sql`|\$queryRaw`|\$executeRaw`/.test(text), `${f}: raw query must use a tagged template`);
    }
  }
  const catalog = read("src/lib/intelligence-server/catalog-repo.ts");
  assert.ok(catalog.includes("plainto_tsquery"));
  // Terms are bound with ${...} inside Prisma.sql; no `+` concatenation of SQL text.
  assert.equal(/Prisma\.sql`[^`]*`\s*\+/.test(catalog), false);
  assert.equal(/\+\s*Prisma\.sql/.test(catalog), false);
});

test("no dangerouslySetInnerHTML, innerHTML or remote images in the intelligence UI", () => {
  const dir = join(root, "src/app/dashboard/intelligence");
  const files = walk(dir);
  assert.ok(files.some((f) => f.endsWith("IntelligenceClient.tsx")));
  assert.ok(files.some((f) => f.endsWith("error.tsx")));
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.equal(/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write|eval\(/.test(text), false, f);
    assert.equal(/<img\b|next\/image/.test(text), false, `${f}: logos or remote images are not rendered`);
  }
});

test("intelligence page checks the session and the sidebar links to it", () => {
  assert.ok(read("src/app/dashboard/intelligence/page.tsx").includes("getCurrentUser()"));
  assert.ok(read("src/app/dashboard/layout.tsx").includes("/dashboard/intelligence"));
});

test("no secrets or LLM calls in the engine, and the DB layer is not imported by the engine", () => {
  const files = walk(join(root, "src/lib/intelligence")).filter((f) => f.endsWith(".ts"));
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.equal(/sk-[A-Za-z0-9]{10,}/.test(text), false, f);
    assert.equal(/api\.openai\.com|api\.anthropic\.com/.test(text), false, f);
    assert.equal(/intelligence-server|@\/lib\/db/.test(text), false, f);
  }
  // The adapters never hand the database client to the embedding code.
  assert.equal(/prisma/.test(read("src/lib/intelligence/embedding.ts").replace(/prisma\/schema/g, "")), false);
});

test("env example documents embedding settings with placeholders only", () => {
  const example = read(".env.example");
  for (const k of ["EMBEDDING_PROVIDER", "EMBEDDING_API_KEY", "EMBEDDING_BASE_URL", "EMBEDDING_MODEL", "EMBEDDING_ALLOWED_HOSTS"]) {
    assert.ok(new RegExp(`^${k}=""?`, "m").test(example), k);
  }
  assert.equal(/EMBEDDING_API_KEY="[^"]+"/.test(example), false);
});
