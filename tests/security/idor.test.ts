import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteAnalysis, getAnalysis, listAnalyses } from "../../src/lib/services/analyses.ts";
import type { AnalysisRepo, AnalysisRow } from "../../src/lib/services/analyses.ts";
import { ApiError } from "../../src/lib/api/errors.ts";
import { makeUser } from "../unit/helpers.ts";

class FakeRepo implements AnalysisRepo {
  rows: (AnalysisRow & { deletedAt: Date | null })[] = [];

  async listByUser(userId: string) {
    return this.rows.filter((r) => r.userId === userId && r.deletedAt === null);
  }

  async findByIdAndUser(id: string, userId: string) {
    return this.rows.find((r) => r.id === id && r.userId === userId && r.deletedAt === null) ?? null;
  }

  async softDeleteOwned(id: string, userId: string, now: Date) {
    const row = this.rows.find((r) => r.id === id && r.userId === userId && r.deletedAt === null);
    if (!row) return false;
    row.deletedAt = now;
    return true;
  }
}

const alice = makeUser({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "alice@example.com" });
const mallory = makeUser({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "mallory@example.com" });
const adminUser = makeUser({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", role: "ADMIN" });

function seed() {
  const repo = new FakeRepo();
  repo.rows.push({
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    startupIdea: "Alice idea",
    analysisResult: {},
    createdAt: new Date(),
    userId: alice.id,
    deletedAt: null,
  });
  repo.rows.push({
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    startupIdea: "Orphan legacy row",
    analysisResult: {},
    createdAt: new Date(),
    userId: null,
    deletedAt: null,
  });
  return repo;
}

const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

test("owner can read their own analysis", async () => {
  const repo = seed();
  assert.equal((await getAnalysis(repo, alice, repo.rows[0].id)).startupIdea, "Alice idea");
});

test("another user's analysis returns 404 on read", async () => {
  const repo = seed();
  await assert.rejects(() => getAnalysis(repo, mallory, repo.rows[0].id), is404);
});

test("another user cannot delete it, and it stays intact", async () => {
  const repo = seed();
  await assert.rejects(() => deleteAnalysis(repo, mallory, repo.rows[0].id), is404);
  assert.equal(repo.rows[0].deletedAt, null);
});

test("owner delete is a soft delete and afterwards the row is a 404", async () => {
  const repo = seed();
  await deleteAnalysis(repo, alice, repo.rows[0].id, new Date("2026-04-01T00:00:00Z"));
  assert.ok(repo.rows[0].deletedAt);
  await assert.rejects(() => getAnalysis(repo, alice, repo.rows[0].id), is404);
  await assert.rejects(() => deleteAnalysis(repo, alice, repo.rows[0].id), is404);
});

test("listing is scoped to the caller; ownerless legacy rows are invisible even to admins", async () => {
  const repo = seed();
  assert.equal((await listAnalyses(repo, alice)).length, 1);
  assert.equal((await listAnalyses(repo, mallory)).length, 0);
  assert.equal((await listAnalyses(repo, adminUser)).length, 0);
});
