# Predictive Risk Engine: Security

Status: controls are implemented in code and, where pure, covered by `npm test`. Route handlers, Prisma adapters, the migration and the React UI were never compiled or run in the sandbox. No security scanner, dependency audit or penetration test was run. This page lists controls and their evidence. It is not a clean bill of health.

| Area | Control | Where | Test |
| --- | --- | --- | --- |
| Authentication | Every route calls `requireUser`. The dashboard page redirects when there is no session before rendering. | `src/app/api/risk-*/**`, `src/app/dashboard/risk/page.tsx` | `tests/security/risk-routes.test.ts`, `risk-ui.test.ts` |
| Authorization | `risk:read`, `risk:write`, `risk:explain`, `risk:report` checked per route. FREE has only read and write. | `src/lib/auth/rbac.ts` | `risk-routes.test.ts`, rbac tests |
| IDOR | Each repository method takes the owner id and filters on it. Not owned and missing both return 404. | `src/lib/risk/services/risk-assessment-service.ts`, `src/lib/risk-server/assessment-repo.ts` | `risk-behavior.test.ts` (two users, in memory), `tests/integration/risk-journey.test.ts` |
| Mass assignment | In-repo validator schemas strip unknown keys. The engine rejects unknown input fields. | `src/lib/validation/risk-schemas.ts`, `src/lib/risk/input.ts` | `risk-engine.test.ts`, `risk-routes.test.ts` |
| CSRF | `assertSameOrigin` on POST and PATCH, SameSite cookies. | `src/lib/intelligence/http.ts` | `risk-routes.test.ts` |
| Rate limits and abuse | Per user rules per route, FREE create limit of 3 per minute, 64 KB body cap, 20 scenarios per assessment. | `src/lib/rate-limit/index.ts` | `risk-routes.test.ts` |
| Injection | No raw SQL in risk adapters. Prisma binds values. | `src/lib/risk-server/*` | static route checks |
| Prompt injection | Free text is cleaned, instruction patterns are removed, the model has no tools or database access, output is parsed into claims and each claim must cite retrieved evidence. | `src/lib/risk/explain/sanitize.ts`, `citations.ts`, `prompt.ts` | `risk-explain.test.ts` |
| SSRF | No user supplied URL is fetched. The optional LLM base URL comes from server environment, must be https, rejects private and loopback hosts, and honors `RISK_LLM_ALLOWED_HOSTS`. | `src/lib/risk/explain/provider.ts` | `risk-explain.test.ts` |
| LLM abuse | Disabled by default, concurrency gate, timeout, abort signal. Engine output, stored evidence and the user question go to the configured endpoint when enabled (idea name and idea text do not). Env keys are read through `src/lib/env.ts`. The URL check is by hostname only, so use `RISK_LLM_ALLOWED_HOSTS`. | `src/lib/risk-server/index.ts` | `risk-explain.test.ts` |
| PDF injection | The hand built writer escapes `\`, `(`, `)`, strips control characters, restricts characters, and bounds lines and pages. The file name is fixed. | `src/lib/risk/report/pdf.ts` | `tests/unit/risk-pdf.test.ts` |
| XSS | React text only. No `dangerouslySetInnerHTML`, `innerHTML` or `eval` in risk UI. Evidence links render only when https. Charts are SVG built from numbers and fixed labels. | `src/components/risk/*`, `src/app/dashboard/risk/*` | `tests/security/risk-ui.test.ts` |
| Data exposure | Explicit public projections hide owner ids and input hashes. Responses are `private, no-store`. | `src/lib/risk/public.ts` | `risk-routes.test.ts` |
| Audit | create, scenario create, explain, report and signal update are written to the audit log. | routes | `risk-routes.test.ts` ("state changes are audited", static) |
| Migration safety | Additive only, no DROP, TRUNCATE or DELETE. | `prisma/migrations/20260901000000_risk_engine` | `tests/unit/risk-migration.test.ts` |
| Misleading output | Disclaimer on every response and report. MEASURED, INFERRED and AI labels. Scenarios are labelled HYPOTHETICAL. | engine, UI | `risk-ui.test.ts` |

## Client side note

The dashboard hard codes the signal transition table instead of importing it, because `src/lib/risk/signals.ts` imports `node:crypto` and must not enter the browser bundle. The server remains the authority. `tests/security/risk-ui.test.ts` fails if a risk UI file imports a `node:` module or a server module.

## Not covered

No dependency audit (no registry access). CodeQL and dependency review run in CI only. Rate limiting is in memory per instance. Prompt injection defences reduce risk and do not eliminate it, which is why the model cannot affect scores. No automated accessibility audit was run, and no real browser test.
