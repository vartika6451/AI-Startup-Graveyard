# Architecture (current state)

Derived from reading the source in FEAT-001. Nothing here was run; see the baseline in CODEBASE_AUDIT.md.

## Stack

Next.js 15.2.8 (App Router, Turbopack in dev), React 19, TypeScript, Tailwind v4, Recharts, lucide-react, Prisma 7.8 with `@prisma/adapter-pg` over a `pg` Pool, PostgreSQL. No test framework, no CI, no Dockerfile.

## Layout

| Path | Role |
|---|---|
| `src/app/page.tsx`, `login/`, `signup/` | Landing and auth pages (client) |
| `src/app/dashboard/layout.tsx` | Client layout with the only auth guard (effect redirect, lines 51-54) |
| `src/app/dashboard/{page,database,patterns,saved,trends}/page.tsx` | Server components that call Prisma directly, then pass data to `*Client.tsx` components |
| `src/app/dashboard/risk/*`, `src/components/risk/*` | Risk dashboard: server page checks the session, then `RiskClient.tsx` calls the `/api/risk-*` routes. Charts are inline SVG fed by `src/lib/risk/chart-geometry.ts`. Uncompiled, see RISK_ENGINE_REPORT.md |
| `src/app/dashboard/analyze/page.tsx` | 882-line client page that posts to `/api/analyze` |
| `src/app/api/auth/{login,signup,logout,me}` | Cookie session handlers |
| `src/app/api/{analyze,analyses,analyses/[id],startups}` | Data handlers, no auth |
| `src/app/api/db/reset` | Unauthenticated wipe and reseed |
| `src/lib/db.ts` | Prisma singleton with pg Pool |
| `src/lib/services/crypto.ts` | scrypt password hashing, legacy PBKDF2 verification |
| `src/lib/services/analytics.ts` | Heuristic analysis (keyword tables, `Math.random` scoring, DB lookups for similar startups and lessons) |
| `src/lib/context/{auth,theme}.tsx` | Client contexts |
| `prisma/` | schema, one migration (`20260610055145_init`), seed script |

## Data model

`Startup` 1-N `FailureReason`, `Startup` 1-N `LessonLearned` (both cascade on delete). `MarketTrend`, `StartupAnalysis` (JSON result) and `User` are standalone. There is no relation between `User` and `StartupAnalysis`. Table names are mapped (`startups`, `failureReasons`, `lessonsLearned`, `marketTrends`, `startupAnalyses`, `users`).

## Request flows

- **Login/signup:** client posts credentials, the handler hashes or verifies with `crypto.ts`, then sets `sg_session` to unsigned JSON of the user. `/api/auth/me` parses that cookie and returns it.
- **Analysis:** `/api/analyze` reads `{name, description}`, calls `analyzeIdea`, stores the result in `startupAnalyses`, returns it with `savedId`. The page may add an artificial delay from `localStorage.mockDelay`.
- **Dashboard pages:** server components query Prisma and render client components with the rows.

## Decisions to record going forward

1. Auth will move to server-side verified sessions (FEAT-002). The cookie format is replaced, not extended.
2. Seed data will live in one place (`prisma/`), and the HTTP reset route will be removed or admin-gated.
3. The analysis engine is a heuristic and will be described as one. Any AI provider is optional and must degrade to the deterministic path.
4. Reference data must carry sources. No startup facts are added without a source.

## Update after FEAT-002 (security foundation)

The "current state" sections above describe the code before FEAT-002. Now:

- Sessions are opaque random tokens in the `sg_sid` cookie (HttpOnly, SameSite=Lax, Secure in production, 7 days). The `sessions` table stores the SHA-256 of the token with `expiresAt` and `revokedAt`. Logout revokes one session, `POST /api/auth/logout?all=1` revokes all of the user's sessions, and a password reset revokes all.
- `User.role` is a `Role` enum (FREE, PREMIUM, RESEARCHER, ADMIN). The signup form's "persona" is stored in `users.persona` and grants nothing. GUEST means no valid session and is never stored.
- `StartupAnalysis` belongs to a `User` (`userId`, nullable for pre-existing rows) and is soft deleted. `Startup` has `deletedAt`.
- New tables: `sessions`, `passwordResetTokens`, `auditLogs`, `aiUsage`. `aiUsage` is schema only; nothing writes to it yet because the engine is heuristic.
- Route handlers are wrapped by `withApi` / `withApiParams` (`src/lib/api/handler.ts`): request ID, standard `{error:{code,message,requestId}}` body, no stack or database detail.
- Testable logic (session, rbac, rate limit, validation, errors, analyses service) lives in files that import each other with relative `.ts` paths and use no `@/` alias or Next.js imports, so `node --test` can load them. Prisma and `next/headers` sit behind `prisma-store.ts`, `analyses-repo.ts` and `auth/server.ts`.
- `/api/db/reset` is removed. Seeding is `npx prisma db seed`.
- Password reset: `POST /api/auth/password-reset/request` and `/confirm`. Tokens are single use, expire after one hour and are stored hashed. Email delivery is not configured: the token is logged only when `NODE_ENV` is `development`. In production the request creates a token that nobody receives until a mail provider is added.

### Permission matrix

| Permission | Guest | Free | Premium | Researcher | Admin |
|---|---|---|---|---|---|
| startups:read | no | yes | yes | yes | yes |
| analysis:create | no | yes | yes | yes | yes |
| analysis:read:own | no | yes | yes | yes | yes |
| analysis:delete:own | no | yes | yes | yes | yes |
| analysis:read:any | no | no | no | yes | yes |
| audit:read | no | no | no | no | yes |
| users:manage | no | no | no | no | yes |
| intelligence:read | no | yes | yes | yes | yes |
| intelligence:match | no | yes | yes | yes | yes |
| intelligence:compare:own | no | yes | yes | yes | yes |
| intelligence:history:own | no | yes | yes | yes | yes |
| risk:read | no | yes | yes | yes | yes |
| risk:write | no | yes | yes | yes | yes |
| risk:explain | no | no | yes | yes | yes |
| risk:report | no | no | yes | yes | yes |

The matrix is `PERMISSION_MATRIX` in `src/lib/auth/rbac.ts` and is tested. Premium currently has no extra permissions (no paid features exist). `analysis:read:any`, `audit:read` and `users:manage` are defined but no endpoint uses them yet; endpoints enforce ownership only. The four `intelligence:*` permissions are enforced by the Startup Intelligence Engine routes (see STARTUP_INTELLIGENCE_API.md); the `:own` ones are always combined with a userId scoped query. The four `risk:*` permissions are enforced by the Predictive Risk Engine routes (see RISK_ENGINE_ARCHITECTURE.md). Every risk query is filtered by `ownerId`. FREE has `risk:read` and `risk:write` with a stricter create rate limit, and no `risk:explain` or `risk:report`.

## ADRs

### ADR-001: Opaque DB-backed sessions instead of Auth.js or JWT
Status: accepted. The app has one credentials flow. An opaque token with a `sessions` row allows immediate revocation and needs no signing secret. Auth.js could not be installed and adds an adapter layer for no benefit here. Cost: one database read per authenticated request. The middleware can only check that the cookie exists; real validation happens in server code.

### ADR-002: scrypt, an in-repo validator and node:test instead of Argon2id, Zod and Vitest
Status: accepted as a temporary deviation. The npm registry returns 403 in the build environment, so no dependency can be added and `package-lock.json` cannot be regenerated. Used instead: Node's built-in scrypt (memory-hard, per-hash salt, parameters stored in the hash string), `src/lib/validation` (same builder API as Zod for the subset used), and `node:test` run with `--experimental-strip-types` (`npm test`). Upgrade path: add `argon2` or `@node-rs/argon2`, write new hashes with it, keep verifying `scrypt$` and PBKDF2 hashes and rehash on login (`needsRehash` already drives this); swap the validation import for `zod`; port tests to Vitest if desired. Risk accepted: the validator and tests have less coverage of edge cases than the real libraries.

### ADR-003: In-memory rate limiter behind an interface
Status: accepted. `RateLimiter` has one in-memory implementation. State is per process, so multiple instances or serverless cold starts each keep separate counters. Replace with a Redis implementation of the same interface for production at scale.
