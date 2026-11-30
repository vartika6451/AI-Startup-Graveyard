# Startup Intelligence API

**Status: UNCOMPILED and not run.** The route handlers have been checked only by static text tests and by unit tests of the pieces they call. They have not been type checked, built or called over HTTP.

## Conventions

- All routes require a session cookie. No session gives `401`. A role without the permission gives `403`.
- Errors: `{ "error": { "code", "message", "requestId" } }`. Codes: `BAD_REQUEST`, `VALIDATION_FAILED` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `PAYLOAD_TOO_LARGE` (413), `RATE_LIMITED` (429, with `Retry-After`), `INTERNAL` (500, generic message). The `X-Request-Id` header repeats the request ID.
- Validation: unknown body keys are dropped. Bodies are JSON, at most 32 KB. Query values are coerced and bounded.
- POST and DELETE reject a cross-site `Origin` header with 403.
- Responses are `Cache-Control: private, no-store`.
- Rate limits are per user and per route group, in process memory. Defaults in `RULES` (`src/lib/rate-limit/index.ts`).
- Ownership: saved comparisons and search history are always queried with the session user id. Someone else's id and a missing id both return `404`.
- Missing values are `null`. Page size is at most 50.

## Endpoints

| Method and path | Permission | Rate limit (per minute) | Purpose |
|---|---|---|---|
| GET `/api/startups` | startups:read | 120 | Paginated list with legacy filters |
| GET `/api/startups/search` | intelligence:read | 60 | Full text search, filters, sort |
| GET `/api/startups/{id}` | intelligence:read | 120 | Details, outcome, business model, evidence |
| GET `/api/intelligence/suggestions` | intelligence:read | 120 | Name autocomplete |
| POST `/api/intelligence/match` | intelligence:match | 10 | Similar startups for an idea |
| POST `/api/intelligence/competitors` | intelligence:read | 20 | Competitors of a stored startup |
| POST `/api/intelligence/compare` | intelligence:compare:own | 30 | Compare 2 to 6, optionally save |
| GET `/api/intelligence/comparisons` | intelligence:compare:own | 120 | Own saved comparisons |
| GET `/api/intelligence/comparisons/{id}` | intelligence:compare:own | 120 | One saved comparison, owner only |
| DELETE `/api/intelligence/comparisons/{id}` | intelligence:compare:own | 30 | Soft delete, owner only |
| GET `/api/intelligence/history` | intelligence:history:own | 60 | Own recent searches |
| GET `/api/intelligence/export` | intelligence:compare:own | 20 | CSV of an owned comparison |

### GET /api/startups

Query: `search` (max 100), `status` (max 50), `industry` (max 100), `sort` (`funding_desc` default, `funding_asc`, `name_asc`, `name_desc`, `founded_desc`, `founded_asc`), `page` (1 to 1000, default 1), `pageSize` (1 to 50, default 20).
Response 200: `{ data: Startup[], page, pageSize, total, totalPages }`. Each item has the previous fields plus `failureReasons` and `lessonsLearned`. This is a breaking change from the earlier bare array. Changelog: external callers of this route must read `data` instead of the top-level array. Nothing in the repository called this route (the database page queries Prisma directly), so `DatabaseClient.tsx` was not changed.

### GET /api/startups/search

Query: `q` (max 200), `industry`, `outcome`, `fundingStage`, `businessModel` (enums from `taxonomy.ts`), `country`, `sort` (`relevance` default, plus the sorts above), `page`, `pageSize`.
Response 200: `{ data: [{ ...startup, relevance }], page, pageSize, total, totalPages, truncated }`. `truncated` true means the 500 candidate cap was hit and `total` may undercount. A non empty `q` is stored in the caller's history.

### GET /api/startups/{id}

`id` must be a UUID (else 400). 404 when absent or soft deleted.
Response 200: `{ startup, failureReasons, lessonsLearned, businessModel, outcome: { classification, timeline }, evidence: { sources, duplicateGroups, claimGroups, completeness, note } }`.

### GET /api/intelligence/suggestions

Query: `q` (2 to 100 characters), `limit` (1 to 10, default 8). Response: `{ data: string[] }` (stored names and aliases).

### POST /api/intelligence/match

Body: `{ name (1 to 200), description (10 to 5000), filters? { industry, outcome, fundingStage, country, businessModel } }`.
Response 200: `{ algorithmVersion, results[], candidatesConsidered, semantic: { used, reason }, weights, disclaimer }`. Each result has `startupId`, `name`, `score`, `total`, `coverage`, `confidence`, per dimension scores, `explanation[]`, `missingDimensions[]`, `sources[]`, `verificationStatus`, `disclaimer`. An empty database gives `results: []`.

### POST /api/intelligence/competitors

Body: `{ startupId (uuid), limit? (1 to 50, default 20) }`. 404 if the startup does not exist.
Response 200: `{ startupId, competitors: [{ id, name, relationship: { type, basis, reason } }], note }`.

### POST /api/intelligence/compare

Body: `{ ids: uuid[2..6], title? (1 to 120), save? (default false) }`.
Response 200 (not saved) or 201 (saved): `{ comparison: { startups, rows: [{ field, values }], missingStartupIds }, saved: { id, title, createdAt } | null }`. Duplicates in `ids` are merged. 404 when fewer than 2 startups exist, or when saving and any id is missing. Saving writes an audit entry `comparison.create`.

### GET /api/intelligence/comparisons and /{id}

List query: `limit` (1 to 50). List response: `{ data: [{ id, title, startupIds, createdAt }] }`. Detail response: `{ id, title, createdAt, comparison }`. DELETE returns `{ success: true }` and writes `comparison.delete` to the audit log.

### GET /api/intelligence/history

Query `limit` (1 to 50). Response `{ data: [{ id, query, filters, createdAt }] }` for the session user only.

### GET /api/intelligence/export

Query: `comparisonId` (uuid), `format` (`csv` only, default `csv`). Any other format, including `pdf`, gives 400. Response: `text/csv`, attachment `startup-comparison.csv`. Missing values are the word `unavailable`. Cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe.

## Limitations

- PDF export is not implemented (no PDF dependency).
- No endpoint writes sources, events or embeddings. Evidence is read only.
- Rate limits reset on restart and are not shared across instances.
