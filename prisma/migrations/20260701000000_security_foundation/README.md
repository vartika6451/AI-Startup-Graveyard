# 20260701000000_security_foundation

Hand-written migration (no database was available to run `prisma migrate dev`). It has
NOT been executed against PostgreSQL. Run `npx prisma migrate deploy` against a copy first.

## Back up first

Take a backup before applying (`pg_dump "$DATABASE_URL" > backup.sql`). The steps below
are one-way:

- `users.role` is converted from text to the `Role` enum. Every existing user becomes
  `FREE`. The old text value is copied to the new `users.persona` column first, so no
  data is lost.
- `CREATE TABLE IF NOT EXISTS "users"` exists because the init migration does not create
  the table. On a database that already has `users` it does nothing.

## Not changed on purpose

- `startups.fundingRaised` stays `DOUBLE PRECISION` (USD millions). Moving to `Decimal`
  would rewrite the column and change application types; deferred to a later migration.
- Existing `startupAnalyses` rows get `userId = NULL`. They have no known owner and are
  no longer returned by any endpoint. Assign them manually if the owner is known.

## After applying

Passwords stored with the old PBKDF2 scheme still work and are upgraded on login. If the
old accounts were created while `AUTH_SECRET` was unset, set `LEGACY_PASSWORD_SALT` to the
value the old code used as fallback so those users can log in once. The old fallback was
the literal `startup_graveyard_salt_2026_due_diligence` (`HASH_SALT` in
`src/lib/services/crypto.ts` at commit `06d794c`, PBKDF2-SHA512, 1000 iterations). Recover it
with `git show 06d794c:src/lib/services/crypto.ts`. Remove `LEGACY_PASSWORD_SALT` once users
have logged in (each login rehashes to scrypt).

## Demo account

The removed "Quick Demo Login" button used `admin@graveyard.com` / `admin123`. If that
account exists in the target database it still works (as `FREE`). Check and remove it:

```sql
SELECT "id", "email" FROM "users" WHERE "email" = 'admin@graveyard.com';
DELETE FROM "users" WHERE "email" = 'admin@graveyard.com';
```

## Notes on re-running

The `Role` type creation and the `persona` column are idempotent, and the text default on
`users.role` is dropped before the enum cast (it would otherwise make the cast fail). Still
test on a copy, since the migration was never executed.

Promote an administrator explicitly:

```sql
UPDATE "users" SET "role" = 'ADMIN' WHERE "email" = 'you@example.com';
```
