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
| `src/app/dashboard/analyze/page.tsx` | 882-line client page that posts to `/api/analyze` |
| `src/app/api/auth/{login,signup,logout,me}` | Cookie session handlers |
| `src/app/api/{analyze,analyses,analyses/[id],startups}` | Data handlers, no auth |
| `src/app/api/db/reset` | Unauthenticated wipe and reseed |
| `src/lib/db.ts` | Prisma singleton with pg Pool |
| `src/lib/services/crypto.ts` | PBKDF2 password hashing |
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
