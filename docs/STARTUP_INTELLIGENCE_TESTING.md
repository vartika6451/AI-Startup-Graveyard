# Startup Intelligence Testing

## What ran

`npm test` (node:test, `--experimental-strip-types`). Final run for this feature: see the counts in the last section. The tests execute the pure engine, services over in-memory repositories, the validation schemas, rate limit and RBAC modules, small pure helpers used by the routes, and static text checks of the route, adapter and UI source files.

## What did NOT run (and why)

| Check | Status | Reason |
|---|---|---|
| `tsc --noEmit` | NOT RUN | no `node_modules` (npm registry returns 403) |
| `eslint` / `next lint` | NOT RUN | same |
| `next build` | NOT RUN | same |
| `prisma validate`, `prisma generate` | NOT RUN | same. The new models are unvalidated, and the adapters are written against model names (`startupEmbedding`, `startupSource`, `startupEvent`, `startupComparison`, `searchHistory`, `aIUsage`) and fields copied from `schema.prisma` |
| Migration `20260801000000_startup_intelligence` | NOT APPLIED | no Postgres. The SQL is hand written. A test checks only that it contains no destructive statements |
| `tests/integration/intelligence-db.test.ts` | WRITTEN, NOT EXECUTED | skipped unless `TEST_DATABASE_URL` is set. Uses a rolled back transaction |
| Prisma adapters, route handlers, React page | NOT EXECUTED | depend on the above |
| Browser end to end | NOT RUN | no browser, no server. Playwright is not used |
| `docker build` | NOT RUN | no container runtime |
| Load, penetration, accessibility audit | NOT RUN | |

Do not read any claim in this repository as "works" for the NOT RUN rows. CI (`.github/workflows/ci.yml`) is the first place these will run.

## Automated coverage

| File | Covers |
|---|---|
| `tests/unit/intelligence-core.test.ts` | normalisation, taxonomy mapping, business model rules, competitors, outcome |
| `tests/unit/intelligence-matching.test.ts` | weights, missing data never raises score, determinism, explanations, prompt injection text, lexical fallback |
| `tests/unit/intelligence-embedding.test.ts` | provider factory, mocked fetch, timeout, dimension checks, SSRF host rejection, no key in errors |
| `tests/unit/intelligence-evidence.test.ts` | source validation, duplicates, conflicts, completeness |
| `tests/unit/intelligence-services.test.ts` | discovery, comparison, CSV injection, ownership, schemas, module import rules |
| `tests/unit/intelligence-flow.test.ts` | in-process flow: search, idea match, filter, details, competitors, compare, save, export, delete, empty database |
| `tests/security/intelligence-routes.test.ts` | static: every route is wrapped by `withApi`, calls `requireUser`, `requirePermission`, `enforceRateLimit` with its own rule, parses input with a schema, checks origin on writes, audits state changes, no unsafe raw SQL, no raw HTML or images in the UI, env example has placeholders |
| `tests/security/intelligence-behavior.test.ts` | IDOR on comparisons and history, 404 mapping, same origin check, query parsing, SQL injection and XSS payloads as inert data, body keys cannot set weights or user id, pagination bounds, CSV formula escaping, row mapper, concurrency gate and usage callback |
| `tests/integration/intelligence-db.test.ts` | schema objects, full text search with soft delete and injection text, user scoping and cascade (needs Postgres) |

Static tests read source text. They show that a pattern is present, not that the code compiles or behaves correctly at runtime.

## Manual end to end checklist (to run once the app builds)

Prerequisites: `npm ci`, `npx prisma generate`, `npx prisma migrate deploy` on a scratch database, seed loaded, two test users (A and B), `npm run dev`.

1. Log out, open `/dashboard/intelligence`: redirected to `/login`. Call `GET /api/startups/search` without a cookie: 401.
2. Log in as A. Open the page: Search tab shows results or the empty state, with a skeleton while loading.
3. Type `qu`: after about 300 ms a suggestion list appears. Clear the search with the X button.
4. Apply Industry and Outcome filters, change sort, go to page 2 (if more than 12 rows), press Reset filters.
5. Press Details on a result: Business Models, Outcomes and Evidence tabs fill. Missing fields read "Unavailable". The seed rows show no sources and the note "No source is recorded".
6. Similar Startups: submit an idea of at least 10 characters. Results show score, confidence, coverage, explanation lines and the disclaimer. Submit `<script>alert(1)</script>` as the name and as the description: it is shown as text, nothing executes.
7. Competitors: select a startup, press Find related startups. Each entry has a type, basis and reason.
8. Select 2 to 6 results, Compare, then Compare and save. The Saved Comparisons tab lists it. Open, download CSV (open in a spreadsheet: no formula runs), delete.
9. As B, request `GET /api/intelligence/comparisons/{A's id}` and `/api/intelligence/export?comparisonId={A's id}`: both 404. `GET /api/intelligence/history` shows only B's searches.
10. Send 11 match requests within a minute: the 11th returns 429 with `Retry-After`.
11. Send a cross-origin POST (`Origin: https://evil.example`) to `/api/intelligence/match`: 403.
12. Request `/api/intelligence/export?comparisonId=<id>&format=pdf`: 400.
13. Set `EMBEDDING_PROVIDER=local`, repeat step 6: the response says lexical only because no vectors are stored.
14. Keyboard only: tab through the tabs, filters, results and pagination. Check focus rings and that the status line (`aria-live`) announces result counts.
15. Run `TEST_DATABASE_URL=... npm test` and confirm the three DB tests pass.

## Results of the final run

Recorded in `.agents/tasks/task-startup-intelligence-engine/features/FEAT-003.json` (findings) and in the commit message of the documentation commit.
