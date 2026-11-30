# 20260801000000_startup_intelligence

Hand-written, additive migration for the Startup Intelligence Engine. It was NOT applied to
PostgreSQL and `prisma validate` / `prisma generate` were NOT run (no database or npm
registry in the authoring sandbox). Apply to a copy first and take a backup
(`pg_dump "$DATABASE_URL" > backup.sql`).

## What it does

- Adds nullable or defaulted columns to `startups` (country, productName, targetAudience,
  revenueModel, businessModelType, fundingStage, outcome, verificationStatus, tags,
  technologies). Existing columns are unchanged and `status` is kept.
- Creates tables: `startupAliases`, `startupFounders`, `startupSources`, `startupEvents`,
  `startupEmbeddings`, `startupComparisons`, `searchHistory`, plus six enums.
- Adds a generated `startups."searchVector"` tsvector column with a GIN index. It exists
  only in SQL and is not in `schema.prisma`; `prisma migrate dev` may report it as drift.
- No DROP, TRUNCATE or DELETE (enforced by `tests/unit/intel-migration.test.ts`).

## status to outcome mapping

The backfill only updates rows whose `outcome` is still `UNKNOWN`:

| status (case-insensitive) | outcome |
| --- | --- |
| Failed | SHUT_DOWN |
| Acquired | ACQUIRED |
| Active | ACTIVE |
| Successful | ACTIVE |
| anything else | UNKNOWN |

`Failed` is mapped to `SHUT_DOWN` at company level only. Product-level outcomes belong in
`startupEvents` with `outcomeScope = PRODUCT`. All rows remain `verificationStatus =
UNVERIFIED` until a source is attached; the migration verifies nothing.

## pgvector

Not required. Vectors are stored in `startupEmbeddings.vector` as `DOUBLE PRECISION[]`
and ranked in application code. See `docs/STARTUP_INTELLIGENCE_AUDIT.md` for the path to a
`vector(N)` column and HNSW index.

## Rollback

Everything is new, so rollback is a manual `DROP` of the new tables, columns and types,
which this migration deliberately does not do itself.
