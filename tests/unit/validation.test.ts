import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "../../src/lib/validation/index.ts";
import {
  analyzeSchema, idParamSchema, loginSchema, resetConfirmSchema, signupSchema, startupsQuerySchema,
} from "../../src/lib/validation/schemas.ts";

test("string rules: trim, min, max, email", () => {
  assert.equal(z.string().trim().min(2).parse("  ab "), "ab");
  assert.equal(z.string().min(3).safeParse("ab").success, false);
  assert.equal(z.string().max(2).safeParse("abc").success, false);
  assert.equal(z.string().email().safeParse("nope").success, false);
  assert.equal(z.string().email().safeParse("a@b.co").success, true);
  assert.equal(z.string().safeParse(5).success, false);
});

test("object strips unknown keys and reports field paths", () => {
  const s = z.object({ a: z.string(), b: z.string().optional() });
  assert.deepEqual(s.parse({ a: "x", extra: 1 }), { a: "x" });
  const bad = s.safeParse({});
  assert.equal(bad.success, false);
  if (!bad.success) assert.equal(bad.error.issues[0].path, "a");
  assert.equal(s.safeParse(null).success, false);
  assert.equal(s.safeParse([]).success, false);
});

test("enum rejects unknown values", () => {
  assert.equal(z.enum(["a", "b"]).safeParse("c").success, false);
  assert.equal(z.enum(["a", "b"]).parse("a"), "a");
});

test("inherited properties are not read from the input (prototype pollution safe)", () => {
  const s = z.object({ toString: z.string() });
  assert.equal(s.safeParse({}).success, false);
});

test("login schema normalizes email", () => {
  const r = loginSchema.parse({ email: "  USER@Example.COM ", password: "x" });
  assert.equal(r.email, "user@example.com");
});

test("signup schema: persona only from allow-list, privilege fields ignored, password length", () => {
  const ok = signupSchema.parse({ name: "Al", email: "a@b.co", password: "0123456789", role: "Founder", isAdmin: true });
  assert.equal("isAdmin" in ok, false);
  assert.equal(signupSchema.safeParse({ name: "Al", email: "a@b.co", password: "0123456789", role: "ADMIN" }).success, false);
  assert.equal(signupSchema.safeParse({ name: "Al", email: "a@b.co", password: "short" }).success, false);
  assert.equal(signupSchema.safeParse({ name: "A", email: "a@b.co", password: "0123456789" }).success, false);
});

test("analyze schema enforces length limits", () => {
  assert.equal(analyzeSchema.safeParse({ name: "x", description: "y" }).success, true);
  assert.equal(analyzeSchema.safeParse({ name: "x", description: "y".repeat(5001) }).success, false);
  assert.equal(analyzeSchema.safeParse({ name: "  ", description: "y" }).success, false);
});

test("id param must be a uuid", () => {
  assert.equal(idParamSchema.safeParse({ id: "11111111-1111-4111-8111-111111111111" }).success, true);
  assert.equal(idParamSchema.safeParse({ id: "1; DROP TABLE" }).success, false);
});

test("startups query and reset confirm schemas", () => {
  assert.equal(startupsQuerySchema.safeParse({ search: "x".repeat(101) }).success, false);
  assert.equal(startupsQuerySchema.safeParse({}).success, true);
  assert.equal(resetConfirmSchema.safeParse({ token: "short", password: "0123456789" }).success, false);
});

test("number: finite, int, bounds, coerce", () => {
  assert.equal(z.number().parse(1.5), 1.5);
  assert.equal(z.number().safeParse(NaN).success, false);
  assert.equal(z.number().safeParse(Infinity).success, false);
  assert.equal(z.number().safeParse("5").success, false);
  assert.equal(z.number().coerce().parse("5"), 5);
  assert.equal(z.number().coerce().safeParse("").success, false);
  assert.equal(z.number().coerce().safeParse("abc").success, false);
  assert.equal(z.number().int().safeParse(1.5).success, false);
  assert.equal(z.number().min(1).safeParse(0).success, false);
  assert.equal(z.number().max(50).safeParse(51).success, false);
});

test("boolean: strict unless coerce", () => {
  assert.equal(z.boolean().parse(true), true);
  assert.equal(z.boolean().safeParse("true").success, false);
  assert.equal(z.boolean().coerce().parse("false"), false);
  assert.equal(z.boolean().coerce().safeParse("yes").success, false);
});

test("array: item validation, bounds, indexed paths", () => {
  const s = z.array(z.string().min(2)).min(1).max(2);
  assert.deepEqual(s.parse(["ab"]), ["ab"]);
  assert.equal(s.safeParse([]).success, false);
  assert.equal(s.safeParse(["ab", "cd", "ef"]).success, false);
  assert.equal(s.safeParse("ab").success, false);
  const bad = s.safeParse(["a"]);
  assert.equal(bad.success, false);
  if (!bad.success) assert.equal(bad.error.issues[0].path, "[0]");
});

test("default: applied for missing input, validated otherwise", () => {
  const s = z.object({ n: z.number().int().default(3) });
  assert.deepEqual(s.parse({}), { n: 3 });
  assert.deepEqual(s.parse({ n: 7 }), { n: 7 });
  assert.equal(s.safeParse({ n: "x" }).success, false);
});
