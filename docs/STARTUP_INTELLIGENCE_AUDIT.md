# Startup Intelligence Audit

Scope: Feature 01, Startup Intelligence Engine. Written from inspection of the repository at
branch `feat/startup-intelligence-engine`.

## Verification status of this work

The authoring sandbox had no npm registry access and no Postgres. These were NOT run:
`prisma validate`, `prisma generate`, `prisma migrate`, `tsc`, `eslint`, `next build`. The
schema additions and `prisma/migrations/20260801000000_startup_intelligence/migration.sql`
were NOT validated by Prisma and NOT applied to a database. Only `npm test` (node:test) ran,
including a static test of the migration text. Treat everything below that depends on Prisma
or SQL behavior as untested.

## Existing

- `prisma/schema.prisma`: `Startup` (name, description, industry, businessModel, status,
  fundingRaised in USD millions, foundedYear, closedYear, website, deletedAt),
  `FailureReason` (category, description), `LessonLearned`, `MarketTrend`,
  `StartupAnalysis` (owner-scoped), `User`/`Session`/`AuditLog`/`AIUsage`.
- `src/lib/services/analytics.ts`: keyword heuristic engine (`analyzeIdea`, breakdown, risk,
  opportunity, pivot, verdict) and `findSimilarStartups`, which loads every non-deleted
  startup and scores by industry equality plus word overlap.
- `src/app/api/startups/route.ts`: authenticated GET with `contains` search on name and
  description, filters on status and industry, no pagination, returns all rows with relations.
- `src/app/dashboard/database/DatabaseClient.tsx`: receives all startups and filters
  client-side with substring matching.
- Auth, RBAC, rate limiting, audit log, validation helpers, `withApi` wrapper.

## Missing

- Provenance: no source, citation, retrieval date or verification state for any fact.
- Typed outcome: `status` is free text; `industry` and `businessModel` are free text.
- Aliases, founders, timeline events, country, product name, target audience, revenue model.
- Embeddings and any semantic search. Matching is keyword overlap only.
- Full-text search and pagination. Saved comparisons and search history.
- `AIUsage` exists but nothing writes to it, so there is no cost or usage accounting.

## Duplicates to avoid

Do not add a second startup table. The new schema extends `startups` and hangs new tables off
it. Do not write a second matching engine: new services must delegate to or wrap
`analytics.ts` (`analyzeIdea`, `getIdeaBreakdown`, `findSimilarStartups`) rather than copy it.
`status` stays for compatibility; `outcome` is its typed form (mapping in the migration README).

## Database gaps

- `findSimilarStartups` and `/api/startups` do full scans; there is no search index.
- `fundingRaised` is `Float` (kept, see the security_foundation README).
- `industry` and `status` have b-tree indexes but no normalization, so "Fintech" and
  "FinTech" would be different buckets.
- `prisma/seed.ts` begins with `deleteMany()` on failure reasons, lessons, startups and
  market trends. Running it on a populated database erases curated data. It must not be run
  against any database holding real intelligence data.

## Seed data provenance

`prisma/seed.ts` contains ten companies: Quibi, Juicero, Beepi, Homejoy, Fast, Theranos,
MoviePass, Color Labs, Fab.com, Secret. They are real, widely reported failures, but the
figures (funding amounts, years, quoted spend) and failure narratives carry no citation in the
repository and have NOT been verified against sources. They are all loaded as
`verificationStatus = UNVERIFIED`. Each needs a human-checked source before it is shown as
verified. This work adds no companies, sources, funding figures or events: nothing is invented,
and source rows are created only when a real URL has actually been checked.

## Security concerns

- `/api/startups` returns unbounded results; add pagination caps and a rate limit.
- User-owned tables (`startupComparisons`, `searchHistory`) must be filtered by `userId` in
  every query, mirroring `analyses-repo.ts`, and covered by IDOR tests.
- Search text goes into SQL only through parameters (`plainto_tsquery`/Prisma tagged
  templates), never string concatenation.
- Source URLs are untrusted input: accept `http(s)` only, never fetch them server-side
  without an allowlist (SSRF), and render them with `rel="noopener noreferrer"`.
- Any external embedding provider receives user text: gate it by env flag, record it in
  `AIUsage`, and document it in `SECURITY.md`.

## Architecture recommendations

- pgvector decision: not required. Store vectors in `startupEmbeddings.vector` as
  `Float[]` and rank in application code. At the current corpus size (tens to low thousands of
  rows) a linear cosine scan is cheap. When the row count or latency justifies it, add the
  `vector` extension, a `vector(N)` column for one fixed model and dimension, and an HNSW
  index (`vector_cosine_ops`), backfilled from the array column. Embeddings are keyed by
  `(startupId, provider, model, version)` with a `contentHash` so stale vectors are detected.
- Hybrid ranking: combine the Postgres full-text rank (`searchVector`), the existing keyword
  score and, when embeddings exist, cosine similarity. Without embeddings it must degrade to
  the first two and say so.
- AIUsage plan: any code path that calls an external model writes one `AIUsage` row
  (userId, provider, model, token counts) after the call. Local heuristic paths write none.
- Evidence: claims link to `startupSources` through `claimKey`; the UI shows
  verification status and confidence, and shows "no source" rather than a guess.
- Outcome scope: `startupEvents.outcomeScope` separates company-level from product-level
  outcomes (a product shutdown is not a company failure).

## Phased plan

1. Audit and additive schema and migration (this change).
2. Pure services with repo interfaces: filtering and pagination, hybrid matching wrapping
   `analytics.ts`, comparison, evidence listing. Unit tests with in-memory repos.
3. API routes (`withApi`, `requireUser`, rate limits, validation) and dashboard UI.
4. Provenance review of seed data, then embeddings behind a feature flag with `AIUsage`.
5. Optional pgvector migration when scale requires it.
