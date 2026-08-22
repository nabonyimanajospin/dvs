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

- Staff and admin tokens are stored in **httpOnly cookies** (not localStorage).
- CSRF protection uses a double-submit cookie pattern for browser sessions.
- Login attempts are rate-limited per IP + email.
- Student portal uses a separate cookie (`student_access_token`).

## Cookies

Development uses `SameSite=Lax` without the `Secure` flag so HTTP localhost works. In production behind HTTPS, cookies should be served over TLS only. Review cookie flags in `dvs-backend/app/api/v1/endpoints/auth.py` before go-live.

**Production hosting note:** Prefer a same-origin API (`https://your-domain/api/` proxied to the backend) so browser cookies and CSRF work without cross-subdomain `Domain=` cookies. If you use `app.example` + `api.example`, you must set a shared cookie domain and retest staff, admin, student, and CSRF writes.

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
