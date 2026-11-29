import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, errors, readJsonBody, toErrorResponse, newRequestId } from "../../src/lib/api/errors.ts";
import { withApi, withApiParams } from "../../src/lib/api/handler.ts";
import { z } from "../../src/lib/validation/index.ts";

async function body(res: Response) {
  return (await res.json()) as { error: { code: string; message: string; requestId: string } };
}

test("unknown errors never leak message, stack, or database detail", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const secret = new Error('relation "users" does not exist at /srv/app/db.ts:42 password=hunter2');
    const res = toErrorResponse(secret, "req-1");
    const text = JSON.stringify(await body(res));
    assert.equal(res.status, 500);
    assert.equal(text.includes("hunter2"), false);
    assert.equal(text.includes("relation"), false);
    assert.equal(text.includes("db.ts"), false);
    assert.equal(text.includes("stack"), false);
  } finally {
    console.error = original;
  }
});

test("response has the standard shape with request id header", async () => {
  const res = toErrorResponse(errors.notFound(), "req-2");
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("X-Request-Id"), "req-2");
  assert.deepEqual(Object.keys((await body(res)).error).sort(), ["code", "message", "requestId"]);
});

test("validation errors map to 400 VALIDATION_FAILED", async () => {
  const parsed = z.object({ a: z.string() }).safeParse({});
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  const res = toErrorResponse(parsed.error, "req-3");
  assert.equal(res.status, 400);
  assert.equal((await body(res)).error.code, "VALIDATION_FAILED");
});

test("rate limit error carries Retry-After", () => {
  const res = toErrorResponse(errors.rateLimited(30), "r");
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "30");
});

test("withApi wraps thrown errors and sets request id", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const handler = withApi(async () => {
      throw new Error("boom internal");
    });
    const res = await handler(new Request("http://localhost/x"));
    const b = await body(res);
    assert.equal(res.status, 500);
    assert.equal(b.error.requestId, res.headers.get("X-Request-Id"));
    assert.equal(JSON.stringify(b).includes("boom"), false);

    const ok = await withApi(async () => Response.json({ ok: true }))(new Request("http://localhost/x"));
    assert.ok(ok.headers.get("X-Request-Id"));
  } finally {
    console.error = original;
  }
});

test("withApiParams resolves params promise", async () => {
  const h = withApiParams<{ id: string }>(async (_req, params) => Response.json({ id: params.id }));
  const res = await h(new Request("http://localhost/x"), { params: Promise.resolve({ id: "abc" }) });
  assert.deepEqual(await res.json(), { id: "abc" });
});

test("readJsonBody enforces size limit and JSON validity", async () => {
  const big = new Request("http://localhost/", { method: "POST", body: "x".repeat(100) });
  await assert.rejects(() => readJsonBody(big, 50), (e: unknown) => e instanceof ApiError && e.status === 413);
  const bad = new Request("http://localhost/", { method: "POST", body: "{nope" });
  await assert.rejects(() => readJsonBody(bad), (e: unknown) => e instanceof ApiError && e.status === 400);
  const good = new Request("http://localhost/", { method: "POST", body: '{"a":1}' });
  assert.deepEqual(await readJsonBody(good), { a: 1 });
});

test("request ids are unique", () => {
  assert.notEqual(newRequestId(), newRequestId());
});
