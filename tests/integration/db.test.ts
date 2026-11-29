import { test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;

// Runs only when TEST_DATABASE_URL points at a database that already had
// `npx prisma migrate deploy` applied. Otherwise node:test reports it as skipped.
test("migrated schema has the security tables and Role enum", { skip: url ? false : "TEST_DATABASE_URL not set" }, async () => {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url });
  try {
    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    const names = tables.rows.map((r: { table_name: string }) => r.table_name);
    for (const t of ["users", "sessions", "passwordResetTokens", "auditLogs", "aiUsage", "startupAnalyses"]) {
      assert.ok(names.includes(t), `missing table ${t}`);
    }
    const roles = await pool.query("SELECT unnest(enum_range(NULL::\"Role\"))::text AS r");
    assert.deepEqual(roles.rows.map((r: { r: string }) => r.r), ["FREE", "PREMIUM", "RESEARCHER", "ADMIN"]);
  } finally {
    await pool.end();
  }
});
