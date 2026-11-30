import { test } from "node:test";
import assert from "node:assert/strict";
import { authorize, can, PERMISSION_MATRIX, PERMISSIONS, ROLES } from "../../src/lib/auth/rbac.ts";
import { ApiError } from "../../src/lib/api/errors.ts";
import { makeUser } from "./helpers.ts";

test("guest has no permissions", () => {
  for (const p of PERMISSIONS) assert.equal(can("GUEST", p), false);
});

test("only admin can read audit logs and manage users", () => {
  for (const role of ROLES) {
    assert.equal(can(role, "audit:read"), role === "ADMIN");
    assert.equal(can(role, "users:manage"), role === "ADMIN");
  }
});

test("only researcher and admin can read any analysis", () => {
  assert.equal(can("FREE", "analysis:read:any"), false);
  assert.equal(can("PREMIUM", "analysis:read:any"), false);
  assert.equal(can("RESEARCHER", "analysis:read:any"), true);
  assert.equal(can("ADMIN", "analysis:read:any"), true);
});

test("authenticated roles can create and manage their own analyses", () => {
  for (const role of ROLES) {
    assert.equal(can(role, "analysis:create"), true);
    assert.equal(can(role, "analysis:read:own"), true);
    assert.equal(can(role, "analysis:delete:own"), true);
  }
  assert.deepEqual(Object.keys(PERMISSION_MATRIX).sort(), ["ADMIN", "FREE", "GUEST", "PREMIUM", "RESEARCHER"]);
});

test("authorize: 401 without user, 403 for wrong role, user returned otherwise", () => {
  assert.throws(() => authorize(null), (e: unknown) => e instanceof ApiError && e.status === 401);
  const free = makeUser({ role: "FREE" });
  assert.throws(() => authorize(free, ["ADMIN"]), (e: unknown) => e instanceof ApiError && e.status === 403);
  assert.equal(authorize(free), free);
  assert.equal(authorize(free, ["FREE", "ADMIN"]), free);
});

test("risk permissions: guest none, free read/write only, paid and admin roles all four", () => {
  const all = ["risk:read", "risk:write", "risk:explain", "risk:report"] as const;
  for (const p of all) assert.equal(can("GUEST", p), false);
  assert.equal(can("FREE", "risk:read"), true);
  assert.equal(can("FREE", "risk:write"), true);
  assert.equal(can("FREE", "risk:explain"), false);
  assert.equal(can("FREE", "risk:report"), false);
  for (const role of ["PREMIUM", "RESEARCHER", "ADMIN"] as const) for (const p of all) assert.equal(can(role, p), true, `${role} ${p}`);
  // Admin gets no cross-owner risk permission: there is no risk:read:any.
  assert.equal((PERMISSIONS as readonly string[]).some((p) => p.startsWith("risk:") && p.endsWith(":any")), false);
});
