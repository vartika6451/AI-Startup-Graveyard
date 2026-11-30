import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("prisma/migrations/20260801000000_startup_intelligence/migration.sql", "utf8");
const schema = readFileSync("prisma/schema.prisma", "utf8");
const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

test("intelligence migration has no destructive statements", () => {
  for (const re of [/DROP\s+TABLE/i, /DROP\s+COLUMN/i, /TRUNCATE/i, /DELETE\s+FROM/i, /DROP\s+TYPE/i]) {
    assert.doesNotMatch(code, re);
  }
});

test("every new intelligence model has a CREATE TABLE in the migration", () => {
  const models = ["StartupAlias", "StartupFounder", "StartupSource", "StartupEvent", "StartupEmbedding", "StartupComparison", "SearchHistory"];
  for (const m of models) {
    const block = new RegExp(`model ${m} \\{[\\s\\S]*?@@map\\("(\\w+)"\\)`).exec(schema);
    assert.ok(block, `model ${m} missing in schema.prisma`);
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS "${block[1]}"`));
  }
});

test("outcome backfill only touches rows still at UNKNOWN", () => {
  assert.match(code, /UPDATE "startups" SET "outcome"[\s\S]*WHERE "outcome" = 'UNKNOWN'/);
});

test("backfill does not map failed or successful, so a shutdown always needs a source", () => {
  const block = /UPDATE "startups" SET "outcome"[\s\S]*?WHERE "outcome" = 'UNKNOWN'/.exec(code);
  assert.ok(block);
  assert.doesNotMatch(block[0], /'failed'|SHUT_DOWN|'successful'/);
});

test("null claimKey sources are de-duplicated by a partial unique index", () => {
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS "startupSources_startupId_url_nullclaim_key"[^;]*WHERE "claimKey" IS NULL/);
});

test("searchVector is modelled in schema.prisma so migrate dev does not drop it", () => {
  assert.match(schema, /searchVector\s+Unsupported\("tsvector"\)\?/);
  assert.match(schema, /@@index\(\[searchVector\], type: Gin/);
});
