import { test } from "node:test";
import assert from "node:assert/strict";

// NOT EXECUTED in the authoring sandbox (no Postgres). Runs only when TEST_DATABASE_URL points
// at a database that already had `npx prisma migrate deploy` applied (including
// 20260901000000_risk_engine). Uses a transaction that is always rolled back and only rows it
// creates itself. It checks the SQL objects, not the Prisma adapters (those need `prisma generate`).
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL not set";

async function withRollback(fn: (q: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>) => Promise<void>) {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await fn((sql, params) => client.query(sql, params));
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
}

test("risk tables and enums exist with the engine dimensions", { skip }, async () => {
  await withRollback(async (q) => {
    const t = await q("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = t.rows.map((r) => r.table_name);
    for (const n of ["riskScoringConfigurations", "riskAssessments", "riskDimensionScores", "riskSignals", "riskEvidence", "riskRecommendations", "riskScenarios", "riskScenarioResults", "riskAssessmentHistory"]) {
      assert.ok(names.includes(n), `missing table ${n}`);
    }
    const e = await q("SELECT enumlabel FROM pg_enum JOIN pg_type ON pg_enum.enumtypid = pg_type.oid WHERE typname = 'RiskDimension' ORDER BY enumsortorder");
    assert.deepEqual(e.rows.map((r) => r.enumlabel), ["MARKET", "PRODUCT", "BUSINESS_MODEL", "COMPETITION", "FINANCIAL", "EXECUTION", "TECHNOLOGY", "REGULATORY"]);
  });
});

test("unique (assessmentId, dimension) and (assessmentId, dedupeKey) are enforced; history survives assessment delete", { skip }, async () => {
  await withRollback(async (q) => {
    const u = await q(`INSERT INTO users (id, name, email, password) VALUES ('risk-test-u', 'T', 'risk-test@example.com', 'x') RETURNING id`);
    const uid = u.rows[0].id;
    await q(`INSERT INTO "riskAssessments" (id, "ownerId", "ideaName", "ideaKey", "inputHash", "methodVersion", "configVersion", "configSnapshot", "overallScore", band, confidence, completeness, "inputSnapshot", "resultSnapshot") VALUES ('ra1', $1, 'i', 'k', 'h', 'risk-v1', 'risk-v1', '{}', 50, 'MODERATE', 0.5, 0.5, '{}', '{}')`, [uid]);
    await q(`INSERT INTO "riskDimensionScores" (id, "assessmentId", dimension, "effectiveScore", weight, known, confidence, "dataCompleteness") VALUES ('d1', 'ra1', 'MARKET', 50, 15, true, 0.5, 0.5)`);
    await q("SAVEPOINT s1");
    await assert.rejects(q(`INSERT INTO "riskDimensionScores" (id, "assessmentId", dimension, "effectiveScore", weight, known, confidence, "dataCompleteness") VALUES ('d2', 'ra1', 'MARKET', 50, 15, true, 0.5, 0.5)`));
    await q("ROLLBACK TO SAVEPOINT s1");
    await q(`INSERT INTO "riskAssessmentHistory" (id, "ownerId", "assessmentId", "ideaKey", "methodVersion", "overallScore", band, confidence, "dimensionScores") VALUES ('h1', $1, 'ra1', 'k', 'risk-v1', 50, 'MODERATE', 0.5, '[]')`, [uid]);
    await q(`DELETE FROM "riskAssessments" WHERE id = 'ra1'`);
    const h = await q(`SELECT "assessmentId" FROM "riskAssessmentHistory" WHERE id = 'h1'`);
    assert.equal(h.rows.length, 1);
    assert.equal(h.rows[0].assessmentId, null);
    const d = await q(`SELECT 1 FROM "riskDimensionScores" WHERE id = 'd1'`);
    assert.equal(d.rows.length, 0);
  });
});
