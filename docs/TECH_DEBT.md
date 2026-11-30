# Technical Debt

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

## Items

### DEBT-001: Schema lacks indexes
- **Location:** prisma/schema.prisma:9-61; prisma/migrations/20260610055145_init/migration.sql
- **Severity:** Medium
- **Problem:** Only `users.email` is unique. No index on `startups.industry`, `startups.status`, the `startupId` foreign keys, `marketTrends.industry` or `startupAnalyses.createdAt`.
- **Why problematic:** Filters and joins in analytics.ts:261,493 and startups/route.ts:20-26 scan tables.
- **Consequences:** Slow queries at scale.
- **Recommended fix:** Add `@@index` entries in a new migration.
- **Fixed:** no
- **How the fix will be tested:** Apply the migration and check EXPLAIN (needs PostgreSQL).

### DEBT-002: Free-form strings where enums belong; Float for money
- **Location:** prisma/schema.prisma:15-16,68
- **Severity:** Medium
- **Problem:** `Startup.status` and `User.role` are Strings. `fundingRaised` is Float in millions.
- **Why problematic:** Typos create invalid values. Floats lose precision for currency.
- **Consequences:** Data inconsistency.
- **Recommended fix:** Prisma enums for status and role; Decimal or integer minor units for funding.
- **Fixed:** no
- **How the fix will be tested:** Migration test against the existing seed values.

### DEBT-003: No User to StartupAnalysis relation, no soft delete
- **Location:** prisma/schema.prisma:54-72
- **Severity:** High
- **Problem:** Analyses are not owned by users. Deletes are hard deletes.
- **Why problematic:** Blocks authorization (SEC-003) and recovery.
- **Consequences:** Data cannot be scoped per user.
- **Recommended fix:** Add a `userId` FK and `deletedAt`, with a backfill plan for existing rows.
- **Fixed:** no
- **How the fix will be tested:** Migration test with existing rows.

### DEBT-004: Data model has no evidence or sources
- **Location:** prisma/schema.prisma:9-24
- **Severity:** Medium
- **Problem:** Only foundedYear and closedYear. No sources, evidence links or confidence.
- **Why problematic:** Claims about real failures cannot be traced. Project rules forbid fabricated data.
- **Consequences:** Output cannot cite sources.
- **Recommended fix:** Add Source/Evidence models and require a source per failure reason before display.
- **Fixed:** no
- **How the fix will be tested:** Seed validation test: every failure reason has a source.

### DEBT-005: Database pool uses defaults
- **Location:** src/lib/db.ts:13-21
- **Severity:** Low
- **Problem:** Pool has no size, SSL or timeout configuration. The global cache is only used outside production.
- **Why problematic:** Connection limits are left to defaults.
- **Consequences:** Possible connection exhaustion on serverless hosting.
- **Recommended fix:** Configure the pool and document SSL options for DATABASE_URL.
- **Fixed:** no
- **How the fix will be tested:** Load test (needs PostgreSQL).

### DEBT-006: Large single-file modules
- **Location:** src/app/dashboard/analyze/page.tsx (882 lines); src/lib/services/analytics.ts (680 lines)
- **Severity:** Low
- **Problem:** One file mixes data, state and markup (page) or keyword tables and scoring (service).
- **Why problematic:** Hard to test or review.
- **Consequences:** Slower change.
- **Recommended fix:** Split after tests exist.
- **Fixed:** no
- **How the fix will be tested:** Existing behavior tests pass after the split.

## Startup Intelligence Engine (Feature 01)

### DEBT-007: Intelligence code is uncompiled and unrun
- **Location:** src/lib/intelligence-server/*, src/app/api/startups/**, src/app/api/intelligence/**, src/app/dashboard/intelligence/*, prisma/migrations/20260801000000_startup_intelligence
- **Severity:** High
- **Problem:** Written without `node_modules`, Postgres or a browser. Prisma accessor names (for example `aIUsage`), `select` shapes, `Prisma.join` use and React types were not checked by a compiler.
- **Consequences:** The first `npm run build` may fail. The migration and full text search were never executed.
- **Recommended fix:** In CI or a dev machine run `npx prisma validate && npx prisma generate && npx tsc --noEmit && npm run lint && npm run build`, apply the migration to a scratch database, run `TEST_DATABASE_URL=... npm test`, then walk the checklist in docs/STARTUP_INTELLIGENCE_TESTING.md.
- **Fixed:** no

### DEBT-008: No sourced data and no embedding backfill
- **Severity:** Medium
- **Problem:** Seed rows are unsourced. Nothing writes `startupSources`, `startupEvents` or `startupEmbeddings`. Matching is lexical in practice, `knownCompetitorIds` has no column, and solution text is unavailable.
- **Recommended fix:** Reviewed ingestion with `validateSourceInput`, then an embedding backfill job guarded by `AIUsage` accounting.
- **Fixed:** no

### DEBT-009: Smaller known gaps
- In memory rate limiter, per process (SECURITY.md).
- `url-safety.ts` does not resolve DNS (no rebinding protection). Safe only because URLs are never fetched.
- No PDF export. CSV only.
- Candidate retrieval stems tokens before Postgres stems again, so some words miss.
- `/api/startups` response changed from an array to `{ data, page, pageSize, total, totalPages }`.
- Services re-read the startup row per call (extra queries on the details route).
- `dashboard/database/DatabaseClient.tsx` still filters client side over all rows and was not moved to the paginated API.
- Matching weights are unvalidated judgment values.
- The `searchVector` column is modelled as `Unsupported("tsvector")?` with a Gin index. Confirm with `prisma migrate diff` that no drift is reported (not run).
- **Fixed:** no
