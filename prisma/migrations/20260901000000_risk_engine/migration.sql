-- Predictive Risk Engine: additive schema. Hand-written, NOT executed against Postgres.
-- Only CREATE TYPE, CREATE TABLE, CREATE INDEX and ADD CONSTRAINT on new tables. No DROP,
-- TRUNCATE, DELETE, UPDATE or change to an existing table. See README.md in this directory.

-- Enums
DO $$ BEGIN CREATE TYPE "RiskDimension" AS ENUM ('MARKET', 'PRODUCT', 'BUSINESS_MODEL', 'COMPETITION', 'FINANCIAL', 'EXECUTION', 'TECHNOLOGY', 'REGULATORY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RiskBand" AS ENUM ('VERY_LOW', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RiskSignalStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RiskOrigin" AS ENUM ('MEASURED', 'INFERRED', 'AI_GENERATED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RiskEvidenceKind" AS ENUM ('MEASURED', 'USER_PROVIDED', 'AI_GENERATED', 'HISTORICAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "riskScoringConfigurations" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "thresholds" JSONB NOT NULL,
    "unknownPrior" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "riskScoringConfigurations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskAssessments" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "startupId" TEXT,
    "ideaName" TEXT NOT NULL,
    "ideaKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "methodVersion" TEXT NOT NULL,
    "configVersion" TEXT NOT NULL,
    "configSnapshot" JSONB NOT NULL,
    "overallScore" DOUBLE PRECISION NOT NULL,
    "band" "RiskBand" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "completeness" DOUBLE PRECISION NOT NULL,
    "evidenceQuality" DOUBLE PRECISION,
    "inputSnapshot" JSONB NOT NULL,
    "resultSnapshot" JSONB NOT NULL,
    "historySnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "riskAssessments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskDimensionScores" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "dimension" "RiskDimension" NOT NULL,
    "score" DOUBLE PRECISION,
    "effectiveScore" DOUBLE PRECISION NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "known" BOOLEAN NOT NULL,
    "category" "RiskBand",
    "confidence" DOUBLE PRECISION NOT NULL,
    "dataCompleteness" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "riskDimensionScores_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskSignals" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "dimension" "RiskDimension" NOT NULL,
    "code" TEXT NOT NULL,
    "severity" "RiskSeverity" NOT NULL,
    "origin" "RiskOrigin" NOT NULL,
    "title" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "RiskSignalStatus" NOT NULL DEFAULT 'NEW',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "riskSignals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskEvidence" (
    "id" TEXT NOT NULL,
    "signalId" TEXT,
    "dimensionScoreId" TEXT,
    "kind" "RiskEvidenceKind" NOT NULL,
    "note" TEXT NOT NULL,
    "startupId" TEXT,
    "sourceId" TEXT,
    "sourceUrl" TEXT,
    CONSTRAINT "riskEvidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskRecommendations" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "dimension" "RiskDimension" NOT NULL,
    "text" TEXT NOT NULL,
    "priority" INTEGER NOT NULL,
    "phase" TEXT NOT NULL,
    "origin" "RiskOrigin" NOT NULL,
    "impact" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "riskRecommendations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskScenarios" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "riskScenarios_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskScenarioResults" (
    "id" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "refused" BOOLEAN NOT NULL,
    "overallScore" DOUBLE PRECISION,
    "band" "RiskBand",
    "delta" DOUBLE PRECISION,
    "assumptions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "resultSnapshot" JSONB NOT NULL,
    CONSTRAINT "riskScenarioResults_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "riskAssessmentHistory" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "assessmentId" TEXT,
    "startupId" TEXT,
    "ideaKey" TEXT NOT NULL,
    "methodVersion" TEXT NOT NULL,
    "overallScore" DOUBLE PRECISION NOT NULL,
    "band" "RiskBand" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "dimensionScores" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "riskAssessmentHistory_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "riskScoringConfigurations_version_key" ON "riskScoringConfigurations"("version");
CREATE INDEX IF NOT EXISTS "riskAssessments_ownerId_createdAt_idx" ON "riskAssessments"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "riskAssessments_ownerId_ideaKey_createdAt_idx" ON "riskAssessments"("ownerId", "ideaKey", "createdAt");
CREATE INDEX IF NOT EXISTS "riskAssessments_startupId_idx" ON "riskAssessments"("startupId");
CREATE INDEX IF NOT EXISTS "riskAssessments_createdAt_idx" ON "riskAssessments"("createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "riskDimensionScores_assessmentId_dimension_key" ON "riskDimensionScores"("assessmentId", "dimension");
CREATE UNIQUE INDEX IF NOT EXISTS "riskSignals_assessmentId_dedupeKey_key" ON "riskSignals"("assessmentId", "dedupeKey");
CREATE INDEX IF NOT EXISTS "riskSignals_ownerId_dedupeKey_idx" ON "riskSignals"("ownerId", "dedupeKey");
CREATE INDEX IF NOT EXISTS "riskSignals_ownerId_status_idx" ON "riskSignals"("ownerId", "status");
CREATE INDEX IF NOT EXISTS "riskEvidence_signalId_idx" ON "riskEvidence"("signalId");
CREATE INDEX IF NOT EXISTS "riskEvidence_dimensionScoreId_idx" ON "riskEvidence"("dimensionScoreId");
CREATE INDEX IF NOT EXISTS "riskRecommendations_assessmentId_idx" ON "riskRecommendations"("assessmentId");
CREATE INDEX IF NOT EXISTS "riskScenarios_ownerId_assessmentId_idx" ON "riskScenarios"("ownerId", "assessmentId");
CREATE UNIQUE INDEX IF NOT EXISTS "riskScenarioResults_scenarioId_key" ON "riskScenarioResults"("scenarioId");
CREATE INDEX IF NOT EXISTS "riskAssessmentHistory_ownerId_ideaKey_createdAt_idx" ON "riskAssessmentHistory"("ownerId", "ideaKey", "createdAt");
CREATE INDEX IF NOT EXISTS "riskAssessmentHistory_ownerId_createdAt_idx" ON "riskAssessmentHistory"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "riskAssessmentHistory_startupId_idx" ON "riskAssessmentHistory"("startupId");

-- Foreign keys (new tables only)
DO $$ BEGIN ALTER TABLE "riskAssessments" ADD CONSTRAINT "riskAssessments_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskAssessments" ADD CONSTRAINT "riskAssessments_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskDimensionScores" ADD CONSTRAINT "riskDimensionScores_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "riskAssessments"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskSignals" ADD CONSTRAINT "riskSignals_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskSignals" ADD CONSTRAINT "riskSignals_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "riskAssessments"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskEvidence" ADD CONSTRAINT "riskEvidence_signalId_fkey" FOREIGN KEY ("signalId") REFERENCES "riskSignals"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskEvidence" ADD CONSTRAINT "riskEvidence_dimensionScoreId_fkey" FOREIGN KEY ("dimensionScoreId") REFERENCES "riskDimensionScores"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskRecommendations" ADD CONSTRAINT "riskRecommendations_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "riskAssessments"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskScenarios" ADD CONSTRAINT "riskScenarios_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskScenarios" ADD CONSTRAINT "riskScenarios_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "riskAssessments"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskScenarioResults" ADD CONSTRAINT "riskScenarioResults_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "riskScenarios"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskAssessmentHistory" ADD CONSTRAINT "riskAssessmentHistory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "riskAssessmentHistory" ADD CONSTRAINT "riskAssessmentHistory_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "riskAssessments"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
