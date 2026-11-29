# Security Audit

Scope: static review of src/, prisma/, next.config.ts, package.json. All issues start as not fixed; later features update the Fixed field.

## Baseline (captured in FEAT-001)

| Check | Result |
|---|---|
| `npm ci` | Failed. `npm error E403 403 Forbidden - GET https://registry.npmjs.org/zeptomatch/-/zeptomatch-2.1.0.tgz`. The registry is blocked by policy in this sandbox. `node_modules` was not created. |
| `npx tsc --noEmit` | Not run. Needs installed dependencies. |
| `npm run lint` | Not run. Needs installed dependencies. |
| `npm run build` | Not run. Needs installed dependencies and `DATABASE_URL`. |
| `npx prisma generate` | Not run. Needs installed dependencies. |
| Database connectivity | Not run. No `psql`, no `DATABASE_URL`. `docker ps` failed: `could not find a working conmon binary`, so no container runtime is usable. |
| Tests | None exist in the repository. |
| Static review | Done by reading every file under `src/` and `prisma/` plus `README.md`, `package.json`, `next.config.ts`. |

Consequence: every finding below comes from static reading of the code. Nothing was exercised at runtime. Findings are limited to what the source shows.

## Findings

### SEC-001: Session cookie is unsigned JSON
- **Location:** src/app/api/auth/login/route.ts:42-48; src/app/api/auth/signup/route.ts:47-53; src/app/api/auth/me/route.ts:13
- **Severity:** Critical
- **Problem:** `sg_session` stores `JSON.stringify(userPayload)` (id, name, email, role). `/api/auth/me` does `JSON.parse` of the cookie value and returns it with no signature or database lookup.
- **Why problematic:** The server trusts any cookie value the client sends. The cookie is httpOnly, but a client can still send any Cookie header it likes (curl, a proxy).
- **Consequences:** Anyone can impersonate any user or claim any role by crafting the cookie. Any future authorization based on this cookie would be bypassable. Deleted users keep a valid session until expiry.
- **Recommended fix:** Replace with a server-side session: random opaque token stored hashed in a Session table with expiry, or a signed JWT (HMAC, `AUTH_SECRET` required, no fallback). Resolve the user from the database on each request.
- **Fixed:** no
- **How the fix will be tested:** Unit tests for token create/verify/tamper/expiry; route tests that a forged cookie returns 401.

### SEC-002: Unauthenticated destructive database reset
- **Location:** src/app/api/db/reset/route.ts:4-11 (325 lines total)
- **Severity:** Critical
- **Problem:** `POST /api/db/reset` has no auth check and runs `deleteMany` on failureReason, lessonLearned, startup, marketTrend and startupAnalysis, then reseeds from inline data. It is called from src/app/dashboard/layout.tsx:62 and src/app/dashboard/settings/page.tsx:40.
- **Why problematic:** Any anonymous HTTP client can wipe data with one request. The route is not guarded against production use.
- **Consequences:** Total loss of the analyses table and a forced reset of reference data. Trivial denial of service.
- **Recommended fix:** Remove the route from production builds. If a reset is needed, make it an admin-only CLI script (`prisma db seed`) or gate it on a verified admin session plus `NODE_ENV !== 'production'`. Delete the inline seed copy.
- **Fixed:** no
- **How the fix will be tested:** Route test: anonymous and non-admin requests return 401/403 and no rows are deleted; in production mode returns 404.

### SEC-003: IDOR and missing auth on analyses
- **Location:** src/app/api/analyses/[id]/route.ts:10; src/app/api/analyses/route.ts:6; src/app/dashboard/saved/page.tsx:8; src/app/dashboard/page.tsx:17
- **Severity:** High
- **Problem:** `DELETE /api/analyses/:id` deletes by id with no authentication or ownership check. `GET /api/analyses` returns every analysis of every user to anyone. `StartupAnalysis` has no userId column.
- **Why problematic:** No ownership model exists, so no check is possible. Analysis text may contain confidential business ideas.
- **Consequences:** Anyone can read or delete all users' submitted ideas.
- **Recommended fix:** Add a `userId` relation to StartupAnalysis, require a session, scope every query by `userId`, return 404 for other users' records.
- **Fixed:** no
- **How the fix will be tested:** Route tests with two users: user B cannot list or delete user A's analysis.

### SEC-004: Weak password hashing with shared static salt
- **Location:** src/lib/services/crypto.ts:4,9
- **Severity:** High
- **Problem:** PBKDF2-SHA512 with 1000 iterations. The salt is `process.env.AUTH_SECRET` or the hardcoded string `startup_graveyard_salt_2026_due_diligence`, identical for all users.
- **Why problematic:** 1000 iterations is far below current guidance (OWASP: at least 210,000 for PBKDF2-SHA512). A shared salt allows precomputed tables and reveals identical passwords. The fallback secret is public in source. Reusing AUTH_SECRET as a salt mixes two purposes.
- **Consequences:** A leaked users table is cheap to crack offline. Passwords are not checked for length or strength (see SEC-005).
- **Recommended fix:** Use a per-user random salt (16+ bytes) and scrypt or argon2id (or PBKDF2 at 210k+ iterations). Store algorithm parameters in the hash string. Rehash on login for legacy hashes. Fail startup if AUTH_SECRET is missing in production.
- **Fixed:** no
- **How the fix will be tested:** Unit tests: hash/verify round trip, unique salts for equal passwords, legacy hash upgrade path, wrong password rejected.

### SEC-005: No input validation, user-chosen role, no rate limit on auth
- **Location:** src/app/api/auth/signup/route.ts:9-35; src/app/api/auth/login/route.ts:8-15
- **Severity:** High
- **Problem:** Signup accepts any `role` string from the client and stores it (line 33). Email format, password length and name length are not validated. `email.toLowerCase()` throws a TypeError if email is not a string (caught as a 500). No rate limiting on login or signup.
- **Why problematic:** Role is client controlled, so it cannot be used for authorization. Brute force of passwords is unlimited. Non-string JSON gives 500 instead of 400.
- **Consequences:** Privilege escalation once roles gain meaning. Credential stuffing is unthrottled. Account enumeration via the signup error message (signup/route.ts:23).
- **Recommended fix:** Zod schemas at every route boundary. Role as a Prisma enum with a server-assigned default. Rate limit by IP and email.
- **Fixed:** no
- **How the fix will be tested:** Schema unit tests for each rejected input; route tests for 400 on bad types; rate limit test returns 429.

### SEC-006: Analyze endpoint: no validation, no auth, no limits, leaks errors
- **Location:** src/app/api/analyze/route.ts:7,20,34
- **Severity:** Medium
- **Problem:** `request.json()` is destructured without schema validation (line 7). No auth, no rate limit, no max length for name or description. `analysisResult as any` (line 20). Line 34 returns `error?.message` to the client.
- **Why problematic:** Unbounded input is stored in the database and processed by regex-heavy code. Internal error messages (for example Prisma or connection errors) are exposed.
- **Consequences:** Storage abuse, CPU abuse, information disclosure.
- **Recommended fix:** Zod schema with max lengths, require session, rate limit, typed JSON conversion, generic error body with server-side logging.
- **Fixed:** no
- **How the fix will be tested:** Route tests: oversized body returns 400/413, error response contains no internal message.

### SEC-007: Dashboard guarded only on the client
- **Location:** src/app/dashboard/layout.tsx:51-54,77; src/app/dashboard/page.tsx:10-28; src/app/dashboard/saved/page.tsx:8; no middleware file
- **Severity:** Medium
- **Problem:** The redirect to /login runs in a client effect after `/api/auth/me`. Server component pages under /dashboard query Prisma directly without any session check. There is no `src/middleware.ts`.
- **Why problematic:** The auth check is cosmetic. Whether the server-rendered data reaches an unauthenticated client was not verified at runtime.
- **Consequences:** Dashboard data, including all saved analyses, is potentially readable without login.
- **Recommended fix:** Add middleware or a server-side session check that redirects before rendering; scope queries by user.
- **Fixed:** no
- **How the fix will be tested:** Test that unauthenticated requests to /dashboard/* are redirected to /login (needs a running server).

### SEC-008: No security headers
- **Location:** next.config.ts:3-5
- **Severity:** Medium
- **Problem:** Config object is empty. No CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy, X-Content-Type-Options or HSTS.
- **Why problematic:** Defaults leave the app frameable and without CSP.
- **Consequences:** Clickjacking and weaker XSS containment.
- **Recommended fix:** Add `headers()` in next.config.ts with the standard set. Start CSP in report-only mode if inline scripts need it.
- **Fixed:** no
- **How the fix will be tested:** Unit test on headers(); `curl -I` check on a running build.

### SEC-009: Unvalidated filter parameters and `any` typed query
- **Location:** src/app/api/startups/route.ts:7-26
- **Severity:** Low
- **Problem:** `search`, `status`, `industry` come from the query string with no length limit, and `where` is typed `any`. Prisma parameterizes values, so this is not SQL injection.
- **Why problematic:** Unbounded search strings and no pagination (no `take`) on a query that includes two relations.
- **Consequences:** Heavy responses as the table grows.
- **Recommended fix:** Zod query schema, pagination, typed `Prisma.StartupWhereInput`.
- **Fixed:** no
- **How the fix will be tested:** Route tests for limits and pagination.

### SEC-010: Secrets in git history (no finding)
- **Location:** git history, 12 commits
- **Severity:** Info
- **Problem:** Searched with `git log -p --all -S 'postgres://'` and listed all file names ever committed that match env, key, pem or secret. No connection string, `.env` file or key was found. `.gitignore` excludes `.env*`.
- **Why problematic:** None confirmed.
- **Consequences:** None confirmed.
- **Recommended fix:** Keep `.env*` ignored. Add `.env.example` with placeholders only (the README tree lists one but the file does not exist).
- **Fixed:** no
- **How the fix will be tested:** Not applicable.
