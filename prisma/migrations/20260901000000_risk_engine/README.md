# 20260901000000_risk_engine

Hand-written, additive migration for the Predictive Risk Engine. It was NOT applied to
PostgreSQL and `prisma validate` / `prisma generate` were NOT run (no database or npm
registry in the authoring sandbox). Apply to a copy first and take a backup
(`pg_dump "$DATABASE_URL" > backup.sql`).

## What it does

- Creates six enums (`RiskDimension`, `RiskBand`, `RiskSeverity`, `RiskSignalStatus`,
  `RiskOrigin`, `RiskEvidenceKind`).
- Creates nine tables: `riskScoringConfigurations`, `riskAssessments`, `riskDimensionScores`,
  `riskSignals`, `riskEvidence`, `riskRecommendations`, `riskScenarios`, `riskScenarioResults`,
  `riskAssessmentHistory`.
- Adds indexes on `ownerId`, `startupId` and `createdAt`, and unique indexes for
  `(assessmentId, dimension)` and `(assessmentId, dedupeKey)`.
- Foreign keys exist only from new tables to `users`, `startups` and each other. No existing
  table or column is altered. The relation fields added to `User` and `Startup` in
  `schema.prisma` are Prisma-side only and need no SQL.
- No DROP, TRUNCATE, DELETE, UPDATE or `ALTER ... DROP` (enforced by
  `tests/unit/risk-migration.test.ts`).

## Delete rules

- Deleting a user cascades to that user's assessments, signals, scenarios and history
  (private data of a removed account).
- Deleting a startup sets `riskAssessments.startupId` to NULL. The assessment is kept.
- Deleting an assessment cascades to its scores, signals, recommendations and scenarios, but
  `riskAssessmentHistory.assessmentId` is set to NULL, so the trend trail survives.

## Rollback

Drop the nine tables and six types in reverse order. Nothing else depends on them.
