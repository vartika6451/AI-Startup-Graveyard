import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("prisma/migrations/20260901000000_risk_engine/migration.sql", "utf8");
const schema = readFileSync("prisma/schema.prisma", "utf8");
const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

const MODELS = [
  "RiskScoringConfiguration", "RiskAssessment", "RiskDimensionScore", "RiskSignal", "RiskEvidence",
  "RiskRecommendation", "RiskScenario", "RiskScenarioResult", "RiskAssessmentHistory",
];

test("risk migration is additive: no DROP, TRUNCATE, DELETE FROM, UPDATE statement or ALTER ... DROP", () => {
  for (const re of [/DROP\s/i, /TRUNCATE/i, /DELETE\s+FROM/i, /^\s*UPDATE\s/im, /ALTER\s+TABLE[^;]*\sDROP\s/i, /RENAME/i, /ALTER\s+COLUMN/i]) {
    assert.doesNotMatch(code, re, String(re));
  }
});

test("risk migration only alters its own new tables", () => {
  for (const m of code.matchAll(/ALTER TABLE "(\w+)"/g)) assert.match(m[1], /^risk/, m[1]);
});

test("every risk model has a CREATE TABLE and the enums match the engine dimensions", () => {
  for (const m of MODELS) {
    const block = new RegExp(`model ${m} \\{[\\s\\S]*?@@map\\("(\\w+)"\\)`).exec(schema);
    assert.ok(block, `model ${m} missing in schema.prisma`);
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS "${block[1]}"`));
  }
  assert.match(sql, /CREATE TYPE "RiskDimension" AS ENUM \('MARKET', 'PRODUCT', 'BUSINESS_MODEL', 'COMPETITION', 'FINANCIAL', 'EXECUTION', 'TECHNOLOGY', 'REGULATORY'\)/);
  assert.match(sql, /CREATE TYPE "RiskBand" AS ENUM \('VERY_LOW', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'\)/);
});

test("uniqueness and ownership indexes exist", () => {
  assert.match(sql, /UNIQUE INDEX IF NOT EXISTS "riskDimensionScores_assessmentId_dimension_key"/);
  assert.match(sql, /UNIQUE INDEX IF NOT EXISTS "riskSignals_assessmentId_dedupeKey_key"/);
  assert.match(sql, /INDEX IF NOT EXISTS "riskAssessments_ownerId_createdAt_idx"/);
  assert.match(sql, /INDEX IF NOT EXISTS "riskAssessments_startupId_idx"/);
});

test("history survives deletes: assessment and startup links are SET NULL, not CASCADE", () => {
  assert.match(code, /"riskAssessmentHistory_assessmentId_fkey"[^;]*ON DELETE SET NULL/);
  assert.match(code, /"riskAssessments_startupId_fkey"[^;]*ON DELETE SET NULL/);
  assert.match(schema, /model RiskAssessmentHistory[\s\S]*?assessment\s+RiskAssessment\? @relation\([^)]*onDelete: SetNull/);
});

test("User and Startup carry the relation fields", () => {
  assert.match(/model User \{[\s\S]*?\n\}/.exec(schema)![0], /riskAssessments\s+RiskAssessment\[\]/);
  assert.match(/model Startup \{[\s\S]*?\n\}/.exec(schema)![0], /riskAssessments RiskAssessment\[\]/);
});
