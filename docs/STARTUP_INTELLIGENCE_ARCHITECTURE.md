# Startup Intelligence Engine: Architecture

## Verification status

Only `npm test` (node:test with `--experimental-strip-types`) was run. These were NOT run, because the authoring sandbox had no npm registry access, no Postgres and no container runtime: `tsc --noEmit`, `eslint`, `next build`, `prisma validate`, `prisma generate`, `prisma migrate deploy`, the DB integration test, and any browser. The Prisma adapters, route handlers, React code and SQL are therefore **uncompiled and unrun**. The pure engine in `src/lib/intelligence/**` was executed under node only and has not been type checked.

## Layers

```
Browser (React, src/app/dashboard/intelligence)         UNCOMPILED
   |  fetch, same origin, session cookie
Route handlers (src/app/api/startups/**, src/app/api/intelligence/**)   UNCOMPILED
   |  withApi/withApiParams -> requireUser -> requirePermission -> enforceRateLimit -> schema.parse
Composition root (src/lib/intelligence-server/index.ts)  UNCOMPILED
   |  builds services from adapters
Services (src/lib/intelligence/services/*.ts)            unit tested
   |  depend only on repository interfaces
Engine (src/lib/intelligence/*.ts)                       unit tested: normalize, taxonomy,
   |  matching, competitors, outcome, evidence, embedding, guarded-provider, row-mapper, http
Prisma adapters (src/lib/intelligence-server/*-repo.ts)  UNCOMPILED, not run against Postgres
   |  parameterised Prisma API, Prisma.sql for full text search
PostgreSQL (migration 20260801000000_startup_intelligence)  NOT applied anywhere
```

Rule enforced by a test: nothing under `src/lib/intelligence/` may import Prisma, Next.js, the `@/` alias or `intelligence-server`. That is why the adapters live in `src/lib/intelligence-server/` and not in `src/lib/intelligence/repos/` as first planned.

## Request flow (for example POST /api/intelligence/match)

1. `withApi` assigns a request ID and converts any thrown error to the standard `{ error: { code, message, requestId } }` body. Unknown errors are logged server side and returned as a generic 500.
2. `assertSameOrigin` rejects a request whose `Origin` header names another host (403). Session cookies are also `SameSite=Lax`.
3. `requireUser` returns 401 with no valid session. `requirePermission` returns 403 if the role lacks the permission (see the matrix in `docs/ARCHITECTURE.md`).
4. `enforceRateLimit` (per user, in memory) returns 429 with `Retry-After`.
5. `readJsonBody` enforces a 32 KB limit. The schema strips unknown keys, so `weights`, `userId` or `algorithmVersion` in a body never reach a service.
6. The service runs. Errors of type `ServiceError` map to 404 (`NOT_FOUND`) or 400 (`INVALID`) through `mapped()`.
7. Responses carry `Cache-Control: private, no-store`.

## Data access

- Search: `searchVector` (generated tsvector, GIN index) queried with `plainto_tsquery('english', $n)` combined with `||`. Terms are bound parameters. Prefix suggestions use `to_tsquery('english', $n)` with the term reduced to letters and digits and bound as `term:*`. No `$queryRawUnsafe`. A test rejects it anywhere under `src`.
- Every query excludes `deletedAt IS NOT NULL` rows. Comparison and history queries include `userId` in the `WHERE` clause, so another user's id returns no row and the route answers 404.
- Candidate retrieval is bounded (500 rows max, 30 terms, 50 characters per term, 100 ids per lookup). Vectors loaded for semantic search are capped at 5000.
- Only needed columns are selected (`select`).

## Semantic leg and AI usage

- Default `EMBEDDING_PROVIDER=none`: matching is lexical and every response says so (`semantic.used=false` with a reason).
- `local` is a deterministic feature hashing provider. It is lexical in vector form and does not capture meaning.
- `openai` (any OpenAI compatible API) sends the submitted idea text to the configured host. The base URL comes from server env only, must be https, must not be a private or loopback host, and can be restricted with `EMBEDDING_ALLOWED_HOSTS`. The key is read from env and never logged or included in errors.
- `GuardedProvider` caps concurrent provider calls at 4 (extra calls fail fast and matching falls back to lexical), applies a 10 s timeout merged with the request's abort signal, and writes one `AIUsage` row (user, provider, model) per real call. The helper assumes the Prisma accessor `prisma.aIUsage`.
- No LLM is called anywhere and no model has database access. If an LLM is added later its output must pass a validator, it must not set weights, and the call must be logged to `AIUsage`.
- Nothing in this repository writes rows to `startupEmbeddings`. There is no backfill job. Until vectors are stored by some other process, even an enabled provider embeds only the query and scoring stays lexical.

## Known limits

- `url-safety.ts` checks hostnames only. It does no DNS resolution, so it does not stop DNS rebinding. Source URLs are never fetched by this code.
- The rate limiter is per process memory (see `SECURITY.md`).
- Search stems query tokens with a simple stemmer before Postgres applies its own English stemmer. Some words may therefore miss.
- `knownCompetitorIds` has no database column. Competitor entries are all `INFERRED` unless data carrying that field is added.
- PDF export is not implemented.
- Comparison and details read the `startups` rows again per service (a few extra queries per request). Not optimised.
