-- Startup Intelligence Engine: additive schema. Hand-written, NOT executed against Postgres.
-- No DROP, TRUNCATE or DELETE. See README.md in this directory.

-- Enums
DO $$ BEGIN CREATE TYPE "StartupOutcome" AS ENUM ('UNKNOWN', 'ACTIVE', 'ACQUIRED', 'SHUT_DOWN', 'PIVOTED', 'PUBLIC'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "VerificationStatus" AS ENUM ('UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED', 'DISPUTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SourceType" AS ENUM ('NEWS', 'COMPANY_BLOG', 'FILING', 'POSTMORTEM', 'INTERVIEW', 'DATABASE', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "StartupEventType" AS ENUM ('FOUNDED', 'FUNDING', 'LAUNCH', 'PIVOT', 'ACQUISITION', 'LAYOFFS', 'SHUTDOWN', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "DatePrecision" AS ENUM ('DAY', 'MONTH', 'YEAR'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "OutcomeScope" AS ENUM ('COMPANY', 'PRODUCT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- New nullable or defaulted columns on startups (existing columns untouched)
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "country" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "productName" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "targetAudience" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "revenueModel" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "businessModelType" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "fundingStage" TEXT;
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "outcome" "StartupOutcome" NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "technologies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Backfill outcome from the legacy free-text status. Only rows still at the default
-- UNKNOWN are touched, so manual edits are never overwritten. Unmapped statuses stay UNKNOWN. 'failed' and
-- 'successful' are deliberately not mapped: a shutdown needs a source, and a success is not
-- necessarily an active company.
UPDATE "startups" SET "outcome" = CASE lower(trim("status"))
    WHEN 'acquired' THEN 'ACQUIRED'::"StartupOutcome"
    WHEN 'active' THEN 'ACTIVE'::"StartupOutcome"
    ELSE 'UNKNOWN'::"StartupOutcome"
  END
WHERE "outcome" = 'UNKNOWN';

-- Full-text search: generated column + GIN index (raw SQL only, not modelled in Prisma)
ALTER TABLE "startups" ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("name", '')), 'A') ||
    setweight(to_tsvector('english', coalesce("industry", '')), 'B') ||
    setweight(to_tsvector('english', coalesce("description", '')), 'C')
  ) STORED;
CREATE INDEX IF NOT EXISTS "startups_searchVector_idx" ON "startups" USING GIN ("searchVector");

CREATE INDEX IF NOT EXISTS "startups_outcome_idx" ON "startups"("outcome");
CREATE INDEX IF NOT EXISTS "startups_verificationStatus_idx" ON "startups"("verificationStatus");

-- CreateTable
CREATE TABLE IF NOT EXISTS "startupAliases" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    CONSTRAINT "startupAliases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "startupFounders" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    CONSTRAINT "startupFounders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "startupSources" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "publisher" TEXT,
    "title" TEXT,
    "publishedAt" TIMESTAMP(3),
    "retrievedAt" TIMESTAMP(3),
    "sourceType" "SourceType" NOT NULL DEFAULT 'OTHER',
    "excerpt" TEXT,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "confidence" DOUBLE PRECISION,
    "lastCheckedAt" TIMESTAMP(3),
    "claimKey" TEXT,
    CONSTRAINT "startupSources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "startupEvents" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "type" "StartupEventType" NOT NULL,
    "date" TIMESTAMP(3),
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'YEAR',
    "title" TEXT,
    "description" TEXT,
    "outcomeScope" "OutcomeScope" NOT NULL DEFAULT 'COMPANY',
    "sourceId" TEXT,
    CONSTRAINT "startupEvents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "startupEmbeddings" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "vector" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "startupEmbeddings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "startupComparisons" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startupIds" TEXT[],
    "title" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "startupComparisons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "searchHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "filters" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "searchHistory_pkey" PRIMARY KEY ("id")
);

-- Indexes and unique constraints
CREATE UNIQUE INDEX IF NOT EXISTS "startupAliases_startupId_alias_key" ON "startupAliases"("startupId", "alias");
CREATE INDEX IF NOT EXISTS "startupAliases_alias_idx" ON "startupAliases"("alias");
CREATE UNIQUE INDEX IF NOT EXISTS "startupFounders_startupId_name_key" ON "startupFounders"("startupId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "startupSources_startupId_url_claimKey_key" ON "startupSources"("startupId", "url", "claimKey");
-- Postgres treats NULLs as distinct, so sources without a claimKey need their own unique index.
CREATE UNIQUE INDEX IF NOT EXISTS "startupSources_startupId_url_nullclaim_key" ON "startupSources"("startupId", "url") WHERE "claimKey" IS NULL;
CREATE INDEX IF NOT EXISTS "startupSources_startupId_idx" ON "startupSources"("startupId");
CREATE INDEX IF NOT EXISTS "startupSources_claimKey_idx" ON "startupSources"("claimKey");
CREATE INDEX IF NOT EXISTS "startupEvents_startupId_date_idx" ON "startupEvents"("startupId", "date");
CREATE INDEX IF NOT EXISTS "startupEvents_sourceId_idx" ON "startupEvents"("sourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "startupEmbeddings_startupId_provider_model_version_key" ON "startupEmbeddings"("startupId", "provider", "model", "version");
CREATE INDEX IF NOT EXISTS "startupComparisons_userId_createdAt_idx" ON "startupComparisons"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "searchHistory_userId_createdAt_idx" ON "searchHistory"("userId", "createdAt");

-- Foreign keys (guarded so the migration can be re-run)
DO $$ BEGIN ALTER TABLE "startupAliases" ADD CONSTRAINT "startupAliases_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupFounders" ADD CONSTRAINT "startupFounders_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupSources" ADD CONSTRAINT "startupSources_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupEvents" ADD CONSTRAINT "startupEvents_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupEvents" ADD CONSTRAINT "startupEvents_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "startupSources"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupEmbeddings" ADD CONSTRAINT "startupEmbeddings_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "startupComparisons" ADD CONSTRAINT "startupComparisons_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "searchHistory" ADD CONSTRAINT "searchHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
