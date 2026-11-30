import { test } from "node:test";
import assert from "node:assert/strict";

// NOT EXECUTED in the authoring sandbox (no Postgres). Runs only when TEST_DATABASE_URL points
// at a database that already had `npx prisma migrate deploy` applied (including
// 20260801000000_startup_intelligence). It uses a transaction that is always rolled back, and
// inserts only rows it creates itself, so it never touches existing data.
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

test("intelligence tables, enums and the search vector exist", { skip }, async () => {
  await withRollback(async (q) => {
    const t = await q("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = t.rows.map((r) => r.table_name);
    for (const n of ["startupAliases", "startupFounders", "startupSources", "startupEvents", "startupEmbeddings", "startupComparisons", "searchHistory"]) {
      assert.ok(names.includes(n), `missing table ${n}`);
    }
    const c = await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'startups'`);
    for (const col of ["country", "targetAudience", "revenueModel", "businessModelType", "fundingStage", "outcome", "verificationStatus", "tags", "technologies", "searchVector"]) {
      assert.ok(c.rows.some((r) => r.column_name === col), `missing column ${col}`);
    }
  });
});

test("full text search finds a row by description and skips soft-deleted rows, with injection text bound as data", { skip }, async () => {
  await withRollback(async (q) => {
    const live = "11111111-aaaa-4aaa-8aaa-000000000001";
    const dead = "11111111-aaaa-4aaa-8aaa-000000000002";
    const ins = `INSERT INTO "startups" ("id","name","description","industry","businessModel","status","fundingRaised","foundedYear","deletedAt")
                 VALUES ($1,$2,$3,'Fintech','SaaS','Active',1,2020,$4)`;
    await q(ins, [live, "ZzTest Billing", "zzquokka invoicing software", null]);
    await q(ins, [dead, "ZzTest Deleted", "zzquokka invoicing software", new Date()]);
    const hit = await q(
      `SELECT "id" FROM "startups" WHERE "deletedAt" IS NULL AND "searchVector" @@ plainto_tsquery('english', $1)`,
      ["zzquokka"],
    );
    assert.deepEqual(hit.rows.map((r) => r.id), [live]);
    const inj = await q(
      `SELECT "id" FROM "startups" WHERE "deletedAt" IS NULL AND "searchVector" @@ plainto_tsquery('english', $1)`,
      ["'; DROP TABLE startups; --"],
    );
    assert.equal(inj.rows.length, 0);
    const still = await q(`SELECT count(*)::int AS n FROM "startups"`);
    assert.ok((still.rows[0].n as number) >= 1);
  });
});

test("comparison and history rows cascade with the user and are scoped by userId", { skip }, async () => {
  await withRollback(async (q) => {
    const u1 = "22222222-aaaa-4aaa-8aaa-000000000001";
    const u2 = "22222222-aaaa-4aaa-8aaa-000000000002";
    for (const [id, email] of [[u1, "zz-a@example.test"], [u2, "zz-b@example.test"]]) {
      await q(`INSERT INTO "users" ("id","name","email","password") VALUES ($1,'T',$2,'x')`, [id, email]);
    }
    await q(`INSERT INTO "startupComparisons" ("id","userId","startupIds") VALUES ('33333333-aaaa-4aaa-8aaa-000000000001',$1,ARRAY['a','b'])`, [u1]);
    const other = await q(`SELECT 1 FROM "startupComparisons" WHERE "id" = $1 AND "userId" = $2`, ["33333333-aaaa-4aaa-8aaa-000000000001", u2]);
    assert.equal(other.rows.length, 0);
    await q(`DELETE FROM "users" WHERE "id" = $1`, [u1]);
    const gone = await q(`SELECT 1 FROM "startupComparisons" WHERE "userId" = $1`, [u1]);
    assert.equal(gone.rows.length, 0);
  });
});
