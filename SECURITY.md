# Security Policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting for this repository (Security tab, "Report a vulnerability"). Include the affected route or file, steps to reproduce, and the impact you observed. We aim to acknowledge reports within 5 business days.

## Supported versions

Only the `main` branch is supported.

## What is in place

- Opaque, DB-backed sessions (hashed token, 7-day expiry, revocation on logout, "revoke all").
- scrypt password hashing with per-hash salt; legacy PBKDF2 hashes are rehashed on login.
- Ownership checks on saved analyses (other users get 404), soft delete, audit log for deletes and password resets.
- Input validation and a standard error shape on every API route, with request IDs and a 32 KiB body limit.
- In-memory rate limits on login, signup, analyze and password reset.
- Security headers (CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy).
- No destructive HTTP endpoint. Seeding is `npx prisma db seed` only.

## Residual risks

- Rate limiter state is per process, so it is weaker with several instances. X-Forwarded-For is trusted for the client IP, which is only correct behind a proxy that sets it.
- CSP allows `'unsafe-inline'` scripts because Next.js injects inline bootstrap code. A nonce-based CSP is not implemented.
- scrypt is used instead of Argon2id (dependency could not be installed). It is acceptable but Argon2id is the recommended upgrade.
- Password reset emails are not sent (no mail provider). Tokens are logged only in development.
- `/dashboard` middleware checks cookie presence only. Server components for Dashboard and Saved verify the session; the other dashboard pages show public reference data without a server-side session check.
- Signup reveals whether an email is already registered.
- No CSRF token. State-changing routes rely on SameSite=Lax cookies and JSON bodies.
- No two-factor authentication, no account lockout beyond rate limits, no password breach check.
- `npm audit`, `tsc`, lint and the production build were not run when this change was written (registry blocked). CI runs them.
- The migration `20260701000000_security_foundation` was hand-written and not applied to a database when written. Back up before applying.
