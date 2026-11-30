# Predictive Risk Engine: Implementation Report

Branch `feat/predictive-risk-engine`. Read this first: **most of this code has never been compiled or run.** The sandbox that produced it has no `node_modules`, no npm registry access, no Postgres, no browser and no Docker. Only `npm test` (node:test) ran. Items marked "uncompiled" below were written carefully but not type checked, linted, built or executed.

Not run: `tsc --noEmit`, `eslint`, `next build`, `prisma generate`, `prisma migrate deploy`, the database tests (skipped without `TEST_DATABASE_URL`), any real browser or end to end test, any dependency audit or security scan, any accessibility audit.

## 1. Existing architecture

Next.js 15 App Router, TypeScript, Prisma 7 with the pg adapter, Tailwind 4. Pure, unit tested domain code lives in `src/lib/**` with relative `.ts` imports and no Prisma. Prisma adapters sit in `src/lib/*-server/` and are imported only by route handlers. Routes use `withApi` / `withApiParams` (`src/lib/api/handler.ts`), `requireUser` (`src/lib/auth/server.ts`), permission checks (`src/lib/auth/rbac.ts`), rate limits (`src/lib/rate-limit/index.ts`) and an in-repo validator (`src/lib/validation/index.ts`). Feature 01 (Startup Intelligence Engine) provides search, matching, outcomes and evidence that the risk engine reuses through `src/lib/risk-server/history-provider.ts`. Detail: [ARCHITECTURE.md](ARCHITECTURE.md), [RISK_ENGINE_ARCHITECTURE.md](RISK_ENGINE_ARCHITECTURE.md), [STARTUP_INTELLIGENCE_ARCHITECTURE.md](STARTUP_INTELLIGENCE_ARCHITECTURE.md).

## 2. Implemented features

| Feature | Files | State |
| --- | --- | --- |
| Eight dimension scoring, weights, bands, confidence, completeness, missing data rule | `src/lib/risk/{types,config,input,scoring}.ts`, `src/lib/risk/dimensions/*.ts` | Unit tested, not type checked |
| Historical comparison | `src/lib/risk/history.ts`, `src/lib/risk-server/history-provider.ts` | Pure part tested, adapter uncompiled |
| Signals and status transitions | `src/lib/risk/signals.ts` | Unit tested |
| Recommendations roadmap | `src/lib/risk/recommendations.ts` | Unit tested |
| What-if scenarios | `src/lib/risk/scenarios.ts` | Unit tested |
| Trend | `src/lib/risk/trend.ts` | Unit tested |
| Assessment service | `src/lib/risk/services/risk-assessment-service.ts` | Tested with in memory repos |
| Explanation (template, optional LLM, citation checks) | `src/lib/risk/explain/*.ts` | Pure part tested, provider with injected fetch only |
| PDF report | `src/lib/risk/report/pdf.ts` (and report builder) | Tested for structure and escaping, never opened in a PDF reader |
| Calibration hook (interface only, `calibrated: false`) | `src/lib/risk/calibration.ts` | No calibration exists |
| Dashboard, six SVG charts, cards, forms, panels | section 5 | Uncompiled, never rendered |

## 3. Database models and migrations

Migration `prisma/migrations/20260901000000_risk_engine/migration.sql` (additive: CREATE TYPE, CREATE TABLE, indexes, constraints on new tables only). Models in `prisma/schema.prisma`: `RiskAssessment`, `RiskDimensionScore`, `RiskSignal`, `RiskEvidence`, `RiskRecommendation`, `RiskScenario`, `RiskScenarioResult`, `RiskAssessmentHistory`, plus enums `RiskDimension`, `RiskBand`, `RiskSeverity`, `RiskSignalStatus`, `RiskOrigin`, `RiskEvidenceKind`. Every user owned table has `ownerId`. Startup and assessment links use `SET NULL`. The assessment stores input, result, history and config snapshots as JSON. **Not applied to any database and not validated by Prisma.** `tests/unit/risk-migration.test.ts` compares text only. Notes: `prisma/migrations/20260901000000_risk_engine/`.

## 4. API routes

Nine route files, all uncompiled and not called over HTTP. Full table in [RISK_ENGINE_API.md](RISK_ENGINE_API.md).

- `src/app/api/risk-assessments/route.ts` (GET, POST)
- `src/app/api/risk-assessments/[id]/route.ts` (GET)
- `src/app/api/risk-assessments/[id]/signals/route.ts` (GET)
- `src/app/api/risk-assessments/[id]/history/route.ts` (GET)
- `src/app/api/risk-assessments/[id]/scenarios/route.ts` (GET, POST)
- `src/app/api/risk-assessments/[id]/explain/route.ts` (POST)
- `src/app/api/risk-assessments/[id]/report/route.ts` (POST, application/pdf)
- `src/app/api/risk-signals/[id]/route.ts` (PATCH)
- `src/app/api/startups/[id]/risks/route.ts` (GET)

Supporting: `src/lib/risk/public.ts`, `src/lib/validation/risk-schemas.ts`, `src/lib/risk-server/{index,assessment-repo,history-provider}.ts`, permissions `risk:read|write|explain|report` in `src/lib/auth/rbac.ts`, rate rules in `src/lib/rate-limit/index.ts`.

## 5. Frontend components

All uncompiled, never rendered, no real browser test. The client holds no scoring logic and imports no node module.

- `src/app/dashboard/risk/page.tsx` (server session check, redirect to `/login?next=/dashboard/risk`)
- `src/app/dashboard/risk/RiskClient.tsx` (state, history list with search and level filter, overview card, top five factors, recommended actions, historical comparisons with limitations, dimension filter)
- `src/app/dashboard/risk/api.ts` (types, fetch helpers, PDF download, band colors)
- `src/app/dashboard/risk/error.tsx`, `loading.tsx`
- `src/components/risk/Charts.tsx` (radar, category comparison, distribution, trend, signal timeline, scenario comparison; inline SVG, title, description, data table fallback, native tooltips through `<title>`)
- `src/lib/risk/chart-geometry.ts` (pure geometry, unit tested)
- `src/components/risk/DimensionCards.tsx` (category, score, level, indicators with MEASURED/INFERRED/AI labels, evidence, recommendations, confidence)
- `src/components/risk/SignalsPanel.tsx` (high and critical signals with status update)
- `src/components/risk/ScenarioPanel.tsx` (editor with a HYPOTHETICAL banner)
- `src/components/risk/ExplainPanel.tsx` (question picker, statement labels, citations)
- `src/components/risk/AssessmentForm.tsx` (creation form for a subset of inputs, blank means unknown)
- `src/components/risk/Badges.tsx`, `Skeleton.tsx`
- Navigation link in `src/app/dashboard/layout.tsx` (uses the lucide `ShieldAlert` icon, not verified against the installed version)

Charts draw only data returned by the API. With no data they show an empty state. Band colors are white text on backgrounds chosen for at least 4.5:1 contrast by calculation, not measured in a browser. Band names and numbers are always printed, so color is not the only signal. Responsive layout uses Tailwind grid classes and was not viewed.

## 6. AI integrations

Optional, off by default (`RISK_LLM_PROVIDER="none"`, `.env.example`). `src/lib/risk/explain/provider.ts` has a disabled provider and an OpenAI compatible HTTP provider behind a concurrency gate. The model only phrases explanations. It receives sanitised, delimited data, has no tools, and cannot change a score. Its claims must cite retrieved evidence and match numbers in it, or they are dropped. With no model, a deterministic template is used and labelled. The UI labels template and model text and states that scores are MEASURED by the engine. **No real model was ever called.** The `AIUsage` model exists from Feature 01 but this feature does not write to it.

## 7. Security issues found and fixed

No scanner was run, so this lists design level hazards and how the code handles them, not scan results. See [RISK_ENGINE_SECURITY.md](RISK_ENGINE_SECURITY.md) for the control to test mapping.

- Cross-user access: owner scoped repository methods, 404 for not owned. Tested with two in memory users. The Prisma queries are checked only by a static test that looks for `ownerId` in each call.
- Mass assignment: schemas strip unknown keys, the engine rejects unknown fields.
- CSRF, rate limits, body size, scenario cap: implemented and tested statically or in memory.
- Prompt injection and SSRF in the optional LLM path: sanitiser, allowlist, https only, private hosts rejected, citation checks.
- PDF injection: escaping and fixed file name.
- Unknown data treated as safe: fixed by the missing data rule (unknown counts at a prior of 60, and absent inputs inside a partly filled dimension are scored at their worst case, with a property test that omitting an input never lowers a score, see the methodology).
- Early dimension mismatch: commit `0e412b8` aligned dimensions and weights with the required eight.
- Dashboard: the client mirrors the signal transition table because `src/lib/risk/signals.ts` imports `node:crypto`. A static test fails if a UI file imports a node or server module.

Open: no dependency audit, in memory rate limiting per instance, no penetration test.

## 8. Tests executed with actual results

Run in the sandbox with `npm test` at the end of FEAT-004:

```
tests 292, pass 286, fail 0, skipped 6
```

The 6 skipped tests need `TEST_DATABASE_URL`. Before the risk engine the baseline was 165 tests with 161 pass and 4 skipped. Per file counts are in [RISK_ENGINE_TESTING.md](RISK_ENGINE_TESTING.md). UI tests are static text checks. The journey test uses in memory repositories. Nothing was executed against HTTP, a database or a browser.

## 9. Build and deployment status

Not built. `npm run build`, `tsc --noEmit`, `npm run lint` and `prisma generate` have not run for any risk code. CI (`.github/workflows/ci.yml`) is expected to run them and will likely surface compile errors in the adapters, routes and React files. The migration has not been applied. `.env.example` documents the optional LLM variables. No Docker build was run. Nothing was pushed.

## 10. Known limitations

- The score is a heuristic. It is not calibrated, validated or a probability.
- Inputs are mostly user supplied. The assessment form covers 11 of the many engine fields. Other fields are accepted by the API only.
- The seed catalogue is small and unverified, so historical comparison is thin.
- Scenario comparison and trend charts need at least one scenario or two assessments to be informative.
- The radar draws no area with fewer than three scored dimensions.
- PDF layout is plain text only and was not opened in a reader.
- Rate limits are in memory per instance.
- The history list is capped at 20 items in the dashboard and has no pagination controls.
- No i18n. Dates show as ISO dates.

## 11. Remaining tasks

1. Run `npm ci`, `npx prisma generate`, `npx tsc --noEmit`, `npm run lint`, `npm run build` and fix errors.
2. Apply the migration to a scratch database and run the DB tests with `TEST_DATABASE_URL`.
3. Open `/dashboard/risk` in a browser and walk the checklist in [RISK_ENGINE_TESTING.md](RISK_ENGINE_TESTING.md). Add Playwright tests if approved.
4. Run an accessibility audit (contrast, keyboard, screen reader) on the charts and forms.
5. Verify the lucide `ShieldAlert` export and the Tailwind classes in use.
6. Open the generated PDF in a reader.

## 12. Next improvements

- Collect labelled outcomes with sources and implement the calibration hook before any claim about accuracy.
- Add sourced data to the catalogue (DEBT-008) to improve historical comparison.
- Record explanation calls in `AIUsage` and add cost limits if a model is enabled.
- Shared rate limiting (Redis) for multiple instances.
- Full input editor for every engine field, with per field help.
- Pagination and linking an assessment to a catalogue startup from the form.
- Compare two assessments side by side.
