import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DisabledProvider, EmbeddingError, LocalHashingProvider, OpenAICompatibleProvider, contentHash, cosineSimilarity,
  getEmbeddingProvider,
} from "../../src/lib/intelligence/embedding.ts";

const KEY = "sk-super-secret-key";
const okEnv = {
  EMBEDDING_PROVIDER: "openai", EMBEDDING_BASE_URL: "https://api.example.com/v1", EMBEDDING_API_KEY: KEY,
  EMBEDDING_MODEL: "emb-1", EMBEDDING_DIMENSIONS: "3",
};
const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("factory: none is default, local works, unknown and misconfigured degrade to disabled", async () => {
  assert.ok(getEmbeddingProvider({}) instanceof DisabledProvider);
  assert.equal(await getEmbeddingProvider({}).embed(["x"]), null);
  const local = getEmbeddingProvider({ EMBEDDING_PROVIDER: "local" });
  assert.ok(local instanceof LocalHashingProvider);
  assert.equal(local.dimensions, 256);
  const bad = getEmbeddingProvider({ EMBEDDING_PROVIDER: "weird" }) as DisabledProvider;
  assert.ok(bad instanceof DisabledProvider);
  assert.match(bad.reason, /unknown/);
  assert.ok(getEmbeddingProvider({ EMBEDDING_PROVIDER: "local", EMBEDDING_DIMENSIONS: "2" }) instanceof DisabledProvider);
  assert.ok(getEmbeddingProvider({ EMBEDDING_PROVIDER: "openai" }) instanceof DisabledProvider);
  assert.ok(getEmbeddingProvider(okEnv) instanceof OpenAICompatibleProvider);
});

test("local hashing: deterministic, normalised, shared words raise similarity, empty is zero vector", async () => {
  const p = new LocalHashingProvider(128);
  const [a, b, c, e] = (await p.embed(["invoicing for freelancers", "invoicing for freelancers", "garden gnome delivery", ""])) as number[][];
  assert.deepEqual(a, b);
  assert.ok(Math.abs(Math.hypot(...a) - 1) < 1e-9);
  assert.ok(cosineSimilarity(a, b) > 0.999);
  assert.ok(cosineSimilarity(a, c) < 0.5);
  assert.equal(cosineSimilarity(e, a), 0);
  assert.throws(() => new LocalHashingProvider(1), EmbeddingError);
});

test("cosine similarity edge cases", () => {
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-12);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [-1, 0]) + 1) < 1e-12);
});

test("contentHash changes with text and provider identity", () => {
  const p = { id: "local", model: "m", version: "1" };
  assert.equal(contentHash("a", p), contentHash("a", p));
  assert.notEqual(contentHash("a", p), contentHash("b", p));
  assert.notEqual(contentHash("a", p), contentHash("a", { ...p, version: "2" }));
  assert.match(contentHash("a", p), /^[0-9a-f]{64}$/);
});

test("openai provider: SSRF and config rejection", () => {
  const mk = (over: Record<string, string>) => getEmbeddingProvider({ ...okEnv, ...over });
  for (const url of [
    "http://api.example.com/v1", "https://localhost/v1", "https://127.0.0.1/v1", "https://10.0.0.5/v1",
    "https://169.254.169.254/latest", "https://[::1]/v1", "https://user:pw@api.example.com/v1",
    "https://2130706433/v1", "https://api.example.com/v1?x=1", "ftp://api.example.com", "https://intranet/v1",
  ]) {
    const p = mk({ EMBEDDING_BASE_URL: url }) as DisabledProvider;
    assert.ok(p instanceof DisabledProvider, url);
    assert.doesNotMatch(p.reason, new RegExp(KEY));
  }
  assert.ok(mk({ EMBEDDING_ALLOWED_HOSTS: "other.example.com" }) instanceof DisabledProvider);
  assert.ok(mk({ EMBEDDING_ALLOWED_HOSTS: "api.example.com, other.com" }) instanceof OpenAICompatibleProvider);
  assert.ok(mk({ EMBEDDING_API_KEY: "" }) instanceof DisabledProvider);
  assert.ok(mk({ EMBEDDING_DIMENSIONS: "abc" }) instanceof DisabledProvider);
});

test("openai provider: request shape, key only in header, valid response", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const f = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return resp({ data: [{ index: 1, embedding: [0, 1, 0] }, { index: 0, embedding: [1, 0, 0] }] });
  }) as unknown as typeof fetch;
  const p = getEmbeddingProvider(okEnv, f);
  const out = await p.embed(["a", "b"]);
  assert.deepEqual(out, [[1, 0, 0], [0, 1, 0]]);
  assert.equal(seen?.url, "https://api.example.com/v1/embeddings");
  const body = String(seen?.init.body);
  assert.doesNotMatch(body, new RegExp(KEY));
  assert.equal((seen?.init.headers as Record<string, string>).authorization, `Bearer ${KEY}`);
  assert.equal(seen?.init.redirect, "error");
  assert.deepEqual(await p.embed([]), []);
});

test("openai provider: bad responses are rejected and errors never leak the key", async () => {
  const cases: Array<[string, () => Response | Promise<Response>]> = [
    ["wrong count", () => resp({ data: [{ embedding: [1, 2, 3] }] })],
    ["wrong dimensions", () => resp({ data: [{ embedding: [1, 2] }, { embedding: [1, 2] }] })],
    ["non finite", () => resp({ data: [{ embedding: [1, 2, null] }, { embedding: [1, 2, 3] }] })],
    ["string number", () => resp({ data: [{ embedding: [1, 2, "3"] }, { embedding: [1, 2, 3] }] })],
    ["duplicate index", () => resp({ data: [{ index: 0, embedding: [1, 2, 3] }, { index: 0, embedding: [1, 2, 3] }] })],
    ["no data", () => resp({})],
    ["http 500", () => resp({ error: KEY }, 500)],
    ["not json", () => new Response("<html>", { status: 200 })],
    ["fetch throws", () => { throw new Error(`connect failed with ${KEY}`); }],
  ];
  for (const [label, make] of cases) {
    const p = getEmbeddingProvider(okEnv, (async () => make()) as unknown as typeof fetch);
    await assert.rejects(() => p.embed(["a", "b"]), (e: Error) => {
      assert.ok(e instanceof EmbeddingError, label);
      assert.doesNotMatch(e.message, new RegExp(KEY), label);
      return true;
    }, label);
  }
});

test("openai provider: timeout aborts the request", async () => {
  const f = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => {
      if (init.signal?.aborted) rej(new Error("aborted"));
      init.signal?.addEventListener("abort", () => rej(new Error("aborted")));
    })) as unknown as typeof fetch;
  const p = getEmbeddingProvider({ ...okEnv, EMBEDDING_TIMEOUT_MS: "20" }, f);
  await assert.rejects(() => p.embed(["a"]), /timed out|aborted/);
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(() => getEmbeddingProvider(okEnv, f).embed(["a"], { signal: ctl.signal }), EmbeddingError);
});

test("openai provider: batch size limit", async () => {
  const p = getEmbeddingProvider(okEnv, (async () => resp({ data: [] })) as unknown as typeof fetch);
  await assert.rejects(() => p.embed(new Array(65).fill("x")), /too many/);
});
