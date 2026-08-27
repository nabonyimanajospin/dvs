# Security

## Reporting vulnerabilities

If you discover a security issue in DDVS, report it privately to your project lead or security contact. Do not open public issues for unpatched vulnerabilities.

## Production checklist

Before deploying to production, confirm:

- [ ] `ENV=production` in backend `.env`
- [ ] `SECRET_KEY`, `SUPER_ADMIN_PASSWORD`, and `SIGNING_KEY_PASSWORD` are unique and strong
- [ ] `REDIS_URL` is configured (rate limiting and OTP)
- [ ] MinIO/S3 storage is configured (`MINIO_*`)
- [ ] HTTPS is enforced at the reverse proxy (Nginx)
- [ ] `CORS_ORIGINS` lists only your real frontend domains
- [ ] SMTP is configured and tested (OTP and notifications)
- [ ] Default demo seed is disabled (`SEED_DEMO_DATA=false`)
- [ ] Super-admin password is not force-reset on every restart unless `FORCE_SUPER_ADMIN_PASSWORD_RESET=true`
- [ ] Database backups are scheduled (see `DATABASE.md`)

## Authentication & sessions

- Staff and admin **access/refresh** tokens are stored in **httpOnly cookies** (not localStorage).
- `csrf_token` is **not** httpOnly — JavaScript must read it for the `X-CSRF-Token` header.
- CSRF protection uses a double-submit cookie pattern for browser sessions.
- Login attempts are rate-limited per IP + email.
- Student portal uses a separate cookie (`student_access_token`).

## Cookies

Development uses `SameSite=Lax` without the `Secure` flag so HTTP localhost works. In production behind HTTPS, cookies should be served over TLS only. Review cookie flags in `dvs-backend/app/api/v1/endpoints/auth.py` before go-live.

**Production hosting:** Prefer same-origin API via Nginx (`https://verify.rw/api/` → backend) so cookies and CSRF stay on one host. Split-domain (`api.verify.rw`) needs `Domain=.verify.rw` and a full portal retest. Local Next.js already rewrites `/api/v1` to the backend.

## Refresh tokens

On each `/auth/refresh` the backend issues a **new** refresh cookie (rotation). Stolen refresh tokens are not yet tracked in a server-side session table, so reuse detection / family revoke is still an open production item.

## Signing keys (known pilot limit)

Institution signing keys are encrypted in the database with `SIGNING_KEY_PASSWORD`. For national-scale trust, plan a move to KMS/HSM before long-lived production keys.

## Secrets

- Never commit `.env`, `.env.local`, or `Running.txt` with real passwords.
- Use `Running.txt.example` for shareable local-dev notes.
- Rotate super-admin and signing passwords after first deployment.

## Audit integrity

Run the audit chain verification script periodically:

```powershell
cd dvs-backend
.\venv\Scripts\python.exe scripts\verify_audit_chain.py
```

Schedule this daily in production and alert on failure.
