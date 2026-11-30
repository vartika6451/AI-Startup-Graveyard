# Implementation Roadmap

The task defines six sprints. They are mapped to features FEAT-002 to FEAT-005 below, with what is feasible in this sandbox.

## Environment limits (measured in FEAT-001)

- `npm ci` fails with E403 from the registry. No dependency can be installed, so `tsc`, `lint`, `build`, Vitest and Prisma generate cannot run here.
- No PostgreSQL, no `psql`, and `docker ps` fails (`could not find a working conmon binary`). Migrations cannot be applied or tested against a database.
- No network calls to external AI providers or the web are verified to work.

Consequence: code and migration SQL can be written, but nothing in the list above can be reported as passing from this environment. Each item below states what would remain unverified.

| Sprint | Scope | Feature | Feasible here | Not verifiable here |
|---|---|---|---|---|
| 0 | Audit, baseline, docs | FEAT-001 | Yes (static) | Baseline commands |
| 1 | Security foundation: signed sessions, route auth, Zod validation, headers, env validation, schema migration, tests, repo hygiene (.env.example, SECURITY.md, CI file) | FEAT-002 | Code, migration SQL, test files, CI workflow file | Running tests, build, migration, CI |
| 2 | Evidence-backed data model and core product UI | FEAT-003 | Schema, migration SQL, seed structure, UI code. Source-backed data only: no startup facts without a source, so seed content beyond the existing ten records needs verified sources and may stay empty | Build, UI runtime, migration |
| 3 | AI failure intelligence engine: provider abstraction, retrieval, explainable weighted scoring, validated output, graceful degradation | FEAT-004 | Deterministic scoring and retrieval code, provider interface, tests as files | Any real provider call, running tests |
| 4 | Admin research pipeline | FEAT-005 | Admin-gated ingestion and review workflow code | Fetching external sources (no network), end-to-end run |
| 5 | Selected advanced features | FEAT-005 | Only items that need no external services | Anything depending on third parties |
| 6 | Production readiness: Dockerfile, CI, docs, health check | FEAT-005 | Files written | `docker build` (no runtime), CI execution |

Items that cannot be implemented and verified are to be marked `planned` in the README rather than described as working.

## Ordering and dependencies

FEAT-002 must land first because ownership (`userId`) and real sessions are prerequisites for scoped data in FEAT-003 and for admin gating in FEAT-005. FEAT-004 depends on the evidence model from FEAT-003.

## Issue tracking

Issue IDs (SEC-xxx, COD-xxx, DEBT-xxx) in the audit files map to sprints:

- Sprint 1: SEC-001 to SEC-009, COD-004, COD-005, COD-006, COD-009, COD-008
- Sprint 2: DEBT-001 to DEBT-004, COD-007, COD-001
- Sprint 3: COD-002, COD-003
- Sprint 6: DEBT-005, DEBT-006

## Startup Intelligence Engine (Feature 01)

| Phase | Scope | State |
|---|---|---|
| 1 | Audit, additive schema and migration | Done, schema and SQL not validated or applied |
| 2 | Validation extensions, normalisation, taxonomy, matching, competitors, outcome, evidence, embedding providers, services | Done, unit tested (node only, not type checked) |
| 3 | Prisma adapters, API routes, rate limits, permissions | Written, uncompiled, not run |
| 4 | Dashboard page (7 tabs) | Written, uncompiled, not run in a browser |
| 5 | Tests and docs | Done for what can run. DB test written, not executed. Browser E2E not run |

Next steps, in order: (1) run the full toolchain and fix compile errors (DEBT-007), (2) apply the migration to a scratch database and run the DB test, (3) add sourced data and a reviewed ingestion path (DEBT-008), (4) optional embedding backfill behind `EMBEDDING_PROVIDER` with `AIUsage` accounting, (5) PDF export if a dependency is approved, (6) decide on pgvector when row count justifies it.

## Predictive Risk Engine (Feature 02)

| Phase | Scope | State |
|---|---|---|
| 1 | Architecture, data model, methodology | Done (RISK_ENGINE_ARCHITECTURE.md) |
| 2 | Pure engine: eight dimensions, signals, history, scenarios, trend, assessment service | Done, unit tested (node only, not type checked) |
| 3 | Explanation, PDF writer, request schemas | Done, unit tested |
| 4 | Prisma models, additive migration, adapters, nine routes, permissions, rate limits | Written, uncompiled, migration not applied |
| 5 | Dashboard at `/dashboard/risk`, six SVG charts, geometry helpers, static UI tests | Written, uncompiled, never rendered in a browser |
| 6 | Docs and report | Done (RISK_ENGINE_REPORT.md) |

Next steps, in order: (1) run the full toolchain and fix compile errors (extends DEBT-007), (2) apply `20260901000000_risk_engine` to a scratch database and run the DB tests, (3) browser walk through and accessibility audit of `/dashboard/risk`, (4) collect labelled, sourced outcomes before any calibration claim, (5) optional LLM provider with `AIUsage` accounting, (6) shared rate limiting.
