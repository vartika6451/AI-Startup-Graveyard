# Predictive Risk Engine: Testing

Command: `npm test` (`node --experimental-strip-types --test "tests/**/*.test.ts"`).

## Result of the last run (FEAT-004, sandbox)

290 tests, 284 pass, 0 fail, 6 skipped. The 6 skips are database tests that need `TEST_DATABASE_URL` (no Postgres in the sandbox). Baseline before the risk engine was 165 tests with 161 pass and 4 skipped.

## Risk test files

| File | Tests | Covers |
| --- | --- | --- |
| `tests/unit/risk-engine.test.ts` | 21 | Dimension scoring, weights, bands, missing data, confidence, input validation. |
| `tests/unit/risk-signals-history.test.ts` | 11 | Signal detection, de-duplication, transitions, history analysis, trend. |
| `tests/unit/risk-scenarios-service.test.ts` | 12 | Scenario bounds, refusal, assessment service with in memory repos. |
| `tests/unit/risk-explain.test.ts` | 10 | Question allowlist, sanitiser, citation checks, template fallback, provider guards. |
| `tests/unit/risk-review-fixes.test.ts` | 14 | Partial input handling (adding or omitting fields), atomic assessment write, concurrent dedupe, carried open signals, scenario baseline config, scenario cap under concurrency, owner scoping on the repository contract, LLM env keys. |
| `tests/unit/risk-pdf.test.ts` | 5 | PDF structure and escaping. |
| `tests/unit/risk-migration.test.ts` | 6 | Migration is additive and matches the Prisma models (text comparison). |
| `tests/unit/risk-chart-geometry.test.ts` | 10 | Radar points, trend scaling, empty and single point data, bars, bands, timeline. |
| `tests/security/risk-behavior.test.ts` | 11 | Behavior with in memory repos: role permissions, IDOR with two users, mass assignment, rate limit trips, CSRF origin, SSRF url checks, prompt injection, resource caps. |
| `tests/security/risk-routes.test.ts` | 12 | Static checks of the routes: guard order, Origin and body cap on mutations, audit, fixed PDF file name, owner scoping in the adapters, rate limits, permissions documented. |
| `tests/security/risk-ui.test.ts` | 9 | Static checks of the UI: no unsafe HTML, no chart library, no literal demo data, accessibility hooks, no node imports, HYPOTHETICAL and origin labels, no em dashes. |
| `tests/integration/risk-journey.test.ts` | 1 | Create, signals, status change, scenario, explain, report, history over services with in memory repos. |
| `tests/integration/risk-db.test.ts` | 2 | Skipped without `TEST_DATABASE_URL`. Written, never run. |

## What these tests are not

- The UI tests are static text checks. No React component was rendered.
- There is no real browser end to end test. Playwright is not installed and no browser exists in the sandbox. The journey test exercises services, not HTTP or the UI.
- The Prisma adapters (`src/lib/risk-server/*`) are not executed by any test. Owner scoping and atomicity are tested on the in-memory repositories that implement the same interfaces, and the adapters get a source-text check. The advisory locks and transactions have never run against Postgres.
- The migration test compares text. The SQL was never applied.
- `tsc`, `eslint`, `next build` and `prisma generate` were not run, so type errors in routes, adapters and React files are possible.

## Run in a full environment

```
npm ci
npx prisma generate
npx prisma migrate deploy
npx tsc --noEmit
npm run lint
TEST_DATABASE_URL=postgres://... npm test
npm run build
```

Then open `/dashboard/risk` in a browser and check, by hand: sign in redirect, empty state, create an assessment, all six charts and their data tables, keyboard operation of every control, signal status update, scenario run, explain with each question, PDF download, and a narrow viewport.
