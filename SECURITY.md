# Security

## Reporting vulnerabilities

If you discover a security issue in DDVS, report it privately to your project lead or security contact. Do not open public issues for unpatched vulnerabilities.

## Production checklist

Before deploying to production, confirm:

- [ ] `ENV=production` in backend `.env`
- [ ] `SECRET_KEY`, `AUDIT_HMAC_KEY`, `SUPER_ADMIN_PASSWORD`, and `SIGNING_KEY_PASSWORD` are unique and strong, and kept only on the server
- [ ] `REDIS_URL` is configured (rate limiting and OTP)
- [ ] An S3-compatible bucket is configured (`MINIO_*` settings), ideally with object lock for the daily audit anchors
- [ ] HTTPS is enforced at the reverse proxy (Nginx)
- [ ] `CORS_ORIGINS` lists only your real frontend domains
- [ ] SMTP is configured and tested (OTP and notifications)
- [ ] Default demo seed is disabled (`SEED_DEMO_DATA=false`)
- [ ] Super-admin password is not force-reset on every restart unless `FORCE_SUPER_ADMIN_PASSWORD_RESET=true`
- [ ] Database backups are scheduled (see `DATABASE.md`) and a restore has been rehearsed
- [ ] `REQUIRE_SUPER_ADMIN_MFA=true` (two-step sign-in for the super admin; on by default in the production stack)

## Authentication & sessions

- Staff and admin **access/refresh** tokens are stored in **httpOnly cookies** (not localStorage).
- `csrf_token` is **not** httpOnly — JavaScript must read it for the `X-CSRF-Token` header.
- CSRF protection uses a double-submit cookie pattern for browser sessions.
- Login attempts are rate-limited per IP + email (5 failures, 10-minute block), and an account locks for 15 minutes after 10 failures.
- Passwords are hashed with Argon2.
- Student portal uses a separate cookie (`student_access_token`).

## Cookies

Session cookies are `HttpOnly`. On HTTPS they are `Secure` and `SameSite=Strict`; on plain-HTTP localhost they are
`SameSite=Lax` without `Secure`, so development works. All cookie flags are set in `dvs-backend/app/core/cookies.py`.

**Production hosting:** prefer a same-origin API through nginx (`https://<your domain>/api/` → backend) so cookies and
CSRF stay on one host. A separate API host needs a shared cookie `Domain` and a full retest of every portal.

## Refresh tokens

Access tokens last 30 minutes; refresh tokens 7 days. Every `/auth/refresh` issues a **new** refresh token (rotation),
and sessions are tracked server-side in `refresh_sessions`. Presenting an old, already-used refresh token cancels the
whole session family, so a stolen token stops working for everyone. Users can see and end their sessions under
Devices & sessions.

## Signing keys

Institution signing keys (Ed25519) are stored encrypted. `KMS_PROVIDER` chooses how: `envelope` (default, with
`KMS_MASTER_KEY` or `SIGNING_KEY_PASSWORD`) or `aws` (AWS KMS). For long-lived production keys, prefer a managed key
service. Someone holding both the database and a signing key could sign a document; the daily document register check
reports any signed document without a matching issuance entry in the audit trail (see below).

## Secrets

- Never commit `.env`, `.env.local`, or `Running.txt` with real passwords.
- Use `Running.txt.example` for shareable local-dev notes.
- Rotate super-admin and signing passwords after first deployment.

## Audit integrity

The audit log is a keyed hash chain (`AUDIT_HMAC_KEY`). A background job checks it **every day** on its own: it verifies
the chain, compares it with an anchor stored outside the database (so entries cut off the end are caught), and checks
that every signed document matches an issuance entry. A problem is emailed to the super admin. To run the chain check
by hand:

```powershell
cd dvs-backend
.\venv\Scripts\python.exe scripts\verify_audit_chain.py
```

Whoever holds `AUDIT_HMAC_KEY` could rewrite the chain, so protect that key like the signing keys.
