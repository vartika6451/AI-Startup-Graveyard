# Codebase Audit

## Baseline (captured in FEAT-001)

| Check | Result |
|---|---|
| `npm ci` | Failed. `npm error E403 403 Forbidden - GET https://registry.npmjs.org/zeptomatch/-/zeptomatch-2.1.0.tgz`. The registry is blocked by policy in this sandbox. `node_modules` was not created. |
| `npx tsc --noEmit` | Not run. Needs installed dependencies. |
| `npm run lint` | Not run. Needs installed dependencies. |
| `npm run build` | Not run. Needs installed dependencies and `DATABASE_URL`. |
| `npx prisma generate` | Not run. Needs installed dependencies. |
| Database connectivity | Not run. No `psql`, no `DATABASE_URL`. `docker ps` failed: `could not find a working conmon binary`, so no container runtime is usable. |
| Tests | None exist in the repository. |
| Static review | Done by reading every file under `src/` and `prisma/` plus `README.md`, `package.json`, `next.config.ts`. |

Consequence: every finding below comes from static reading of the code. Nothing was exercised at runtime. Findings are limited to what the source shows.

## Findings

Security findings are in SECURITY_AUDIT.md (SEC-xxx). Code quality findings follow.

### COD-001: Duplicated seed data
- **Location:** src/app/api/db/reset/route.ts:14-320 and prisma/seed.ts (328 lines)
- **Severity:** Medium
- **Problem:** The ten startups and the market trends are written twice, in the reset route and in the seed script.
- **Why problematic:** Two copies drift apart. They already differ: prisma/seed.ts:6-9 does not delete startupAnalysis while the route does (route.ts:11).
- **Consequences:** Reseeding via the route and via the CLI gives different states.
- **Recommended fix:** Single seed module imported by the CLI. Delete the route (see SEC-002).
- **Fixed:** no
- **How the fix will be tested:** Run the seed twice and compare row counts (needs PostgreSQL).

### COD-002: Risk scores use Math.random
- **Location:** src/lib/services/analytics.ts:324-329
- **Severity:** High
- **Problem:** `calculateRiskScore` starts each score from `Math.floor(Math.random() * N) + base`.
- **Why problematic:** The same idea gets different risk numbers on each run. The numbers are not derived from data, yet the UI and README present them as quantified risk.
- **Consequences:** Misleading output for an investor tool; results cannot be reproduced or tested.
- **Recommended fix:** Replace random baselines with deterministic, documented scoring based on matched failure data, and show the method to the user.
- **Fixed:** no
- **How the fix will be tested:** Unit test: same input returns identical output; golden tests for several ideas.

### COD-003: Product claims exceed implementation
- **Location:** README.md (feature table, architecture text); prisma/schema.prisma:57; src/app/dashboard/settings/page.tsx:21-30; src/app/dashboard/analyze/page.tsx:127,153,173
- **Severity:** High
- **Problem:** README says it matches against "real historical analogues" and describes an AI analysis. analytics.ts is keyword heuristics plus Math.random, and the schema comment calls it "mock AI". A `mockDelay` setting adds an artificial wait.
- **Why problematic:** Users may read heuristic output as researched analysis. The artificial delay simulates work.
- **Consequences:** Trust and credibility risk, possible misrepresentation to investors.
- **Recommended fix:** Describe the method honestly in README and UI, remove the artificial delay, ground outputs in cited data.
- **Fixed:** no
- **How the fix will be tested:** Review of README and UI text; check that no setTimeout-based delay remains.

### COD-004: `any` casts and unchecked JSON
- **Location:** src/app/api/analyze/route.ts:20; src/app/api/startups/route.ts:11; src/app/dashboard/saved/page.tsx:15-18; src/app/dashboard/analyze/page.tsx:100; `error: any` in every route catch block
- **Severity:** Medium
- **Problem:** Types are bypassed at the database and API boundaries. `analysisResult` read from the database is cast to `any` with no runtime check.
- **Why problematic:** Stored JSON from older versions can break pages at runtime without a compile error.
- **Consequences:** Runtime crashes on schema drift.
- **Recommended fix:** Zod schemas shared by API and UI; infer types from them.
- **Fixed:** no
- **How the fix will be tested:** tsc passes without `any`; parse test on stored result shapes.

### COD-005: Non-string input crashes auth routes
- **Location:** src/app/api/auth/login/route.ts:15; src/app/api/auth/signup/route.ts:15,30
- **Severity:** Low
- **Problem:** `email.toLowerCase()` and `name.trim()` assume strings.
- **Why problematic:** A JSON number or object causes a TypeError and a 500 response.
- **Consequences:** Wrong status code and noisy logs.
- **Recommended fix:** Covered by Zod validation (SEC-005).
- **Fixed:** no
- **How the fix will be tested:** Route test with non-string body returns 400.

### COD-006: Inconsistent error handling and logging
- **Location:** all src/app/api/**/route.ts catch blocks
- **Severity:** Low
- **Problem:** Errors are logged with `console.error` and the raw error object. Error response shapes differ (`error` string versus `user: null`).
- **Why problematic:** No structured logs and no request correlation. Driver errors could include connection details.
- **Consequences:** Hard to debug and monitor.
- **Recommended fix:** Shared error helper and structured logger.
- **Fixed:** no
- **How the fix will be tested:** Unit test of helper output.

### COD-007: Full-table reads without pagination
- **Location:** src/app/dashboard/saved/page.tsx:8; src/app/api/analyses/route.ts:6; src/app/dashboard/database/page.tsx:8; src/app/dashboard/patterns/page.tsx:8
- **Severity:** Medium
- **Problem:** `findMany` without `take` on analyses, startups and failure reasons. Analyses carry large JSON payloads.
- **Why problematic:** Memory and response size grow without bound.
- **Consequences:** Slow pages as data grows.
- **Recommended fix:** Cursor pagination and selecting only needed columns.
- **Fixed:** no
- **How the fix will be tested:** Route test with more rows than the page size.

### COD-008: Docs reference a missing file
- **Location:** README.md (project tree lists `.env.example`)
- **Severity:** Low
- **Problem:** No `.env.example` exists. `DATABASE_URL` and `AUTH_SECRET` are not documented as required.
- **Why problematic:** New developers cannot start the project from the docs.
- **Consequences:** Setup friction.
- **Recommended fix:** Add `.env.example` and a setup section.
- **Fixed:** no
- **How the fix will be tested:** Follow README on a fresh clone (needs network).

### COD-009: No tests, CI, Dockerfile or SECURITY.md
- **Location:** repository root
- **Severity:** Medium
- **Problem:** None exist; package.json has no test script.
- **Why problematic:** Regressions are not caught automatically.
- **Consequences:** Every change depends on manual checking.
- **Recommended fix:** Add Vitest, a CI workflow (lint, tsc, tests, build), a Dockerfile and SECURITY.md.
- **Fixed:** no
- **How the fix will be tested:** CI run on a pull request (cannot run in this sandbox).
