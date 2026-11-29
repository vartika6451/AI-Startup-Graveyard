-- Security foundation: roles, sessions, ownership, audit, soft delete, indexes.
-- Hand-written. The init migration is untouched. See README.md in this directory.

-- The init migration does not create "users" (it was created out of band, e.g. by
-- `prisma db push`). Create it with the legacy shape when missing so this migration
-- also works on a database built only from migrations.
CREATE TABLE IF NOT EXISTS "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "Role" AS ENUM ('FREE', 'PREMIUM', 'RESEARCHER', 'ADMIN');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Data-preserving role conversion: the old free-text role (Founder, VC Investor, ...)
-- was a self-selected persona with no privileges. Keep it in "persona", and map every
-- existing user to FREE. Promote administrators explicitly afterwards (see README.md).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "persona" TEXT;
UPDATE "users" SET "persona" = "role"::TEXT WHERE "persona" IS NULL;
-- A text default cannot be cast to the enum, so drop it before the type change.
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "Role" USING ('FREE'::"Role");
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'FREE';

-- Soft delete and ownership
ALTER TABLE "startups" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "startupAnalyses" ADD COLUMN "userId" TEXT;
ALTER TABLE "startupAnalyses" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "ip" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passwordResetTokens" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "passwordResetTokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auditLogs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "metadata" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditLogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sessions_tokenHash_key" ON "sessions"("tokenHash");
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");
CREATE UNIQUE INDEX "passwordResetTokens_tokenHash_key" ON "passwordResetTokens"("tokenHash");
CREATE INDEX "passwordResetTokens_userId_idx" ON "passwordResetTokens"("userId");
CREATE INDEX "auditLogs_userId_createdAt_idx" ON "auditLogs"("userId", "createdAt");
CREATE INDEX "auditLogs_action_idx" ON "auditLogs"("action");
CREATE INDEX "aiUsage_userId_createdAt_idx" ON "aiUsage"("userId", "createdAt");
CREATE INDEX "startups_industry_idx" ON "startups"("industry");
CREATE INDEX "startups_status_idx" ON "startups"("status");
CREATE INDEX "startups_foundedYear_idx" ON "startups"("foundedYear");
CREATE INDEX "startups_closedYear_idx" ON "startups"("closedYear");
CREATE INDEX "startupAnalyses_userId_createdAt_idx" ON "startupAnalyses"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "startupAnalyses" ADD CONSTRAINT "startupAnalyses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "passwordResetTokens" ADD CONSTRAINT "passwordResetTokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auditLogs" ADD CONSTRAINT "auditLogs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "aiUsage" ADD CONSTRAINT "aiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
