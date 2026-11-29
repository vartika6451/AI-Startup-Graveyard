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
