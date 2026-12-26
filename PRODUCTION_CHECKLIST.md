# DDVS production checklist

Tick these off with [DEPLOYMENT.md](DEPLOYMENT.md) open; the numbers in brackets are its sections. "Must" means: do not issue a real
document before it is done.

## Must, before the first real document

**Decisions**
- [ ] The domain is final. It is printed inside the QR code of every document (2)
- [ ] A lawyer has read the privacy and terms pages, and the "draft" note is removed
- [ ] The data-protection duties are settled with the national authority (see `docs/OWNER-ACTIONS.md`)

**Settings (4)**
- [ ] Every `<value in brackets>` in `.env` is replaced, and `docker compose -f docker-compose.prod.yml config --quiet` prints nothing
- [ ] `SECRET_KEY`, `SIGNING_KEY_PASSWORD`, `AUDIT_HMAC_KEY`, `DVS_APP_DB_PASSWORD`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and `METRICS_TOKEN` are all different and random
- [ ] The secrets are also in a password manager and on paper, not only on the server
- [ ] `.env` can be read only by its owner (`chmod 600 .env`)

**Running (5, 6, 7)**
- [ ] `docker compose ... ps` shows every service healthy
- [ ] `https://<your-domain>` opens without a warning, and `http://` goes to `https://`
- [ ] `certbot renew --dry-run` succeeds, and the reload hook exists
- [ ] Only ports 22, 80 and 443 answer from outside
- [ ] `python scripts/security_probe.py --backend https://<your-domain> --production` passes
- [ ] The first administrator has changed the password and has two-step sign-in, with the recovery codes kept safely
- [ ] System & health shows email, storage and Redis connected, and the test email arrived (not in spam)
- [ ] One test document was issued, its QR code scanned with a phone, and then withdrawn

**Backups (8)**
- [ ] The nightly backup is scheduled, encrypted, and arrives in the second bucket
- [ ] One restore drill from that bucket says `PASS`, and a restored document verifies
- [ ] The backup decryption key is kept away from the server

**Alerts**
- [ ] `ALERT_EMAIL` or `ALERT_WEBHOOK_URL` is set, and a test alert arrived
- [ ] An outside service checks `https://<your-domain>/health` (the server cannot report its own death)
- [ ] The contact list in `docs/INCIDENT-PLAYBOOK.md` is filled in

## Should, before many institutions use it

- [ ] An independent security test, and its findings corrected
- [ ] Speed measured on this server: `scripts/verify_load.py` (verify by ID: 95% under 300 ms)
- [ ] `SENTRY_DSN` set, so that errors are reported
- [ ] A native speaker has read the Kinyarwanda pages
- [ ] A pilot with one or two institutions is finished (`docs/PILOT-PLAN.md`)
- [ ] Object Lock is on for the document bucket, so that the daily audit fingerprints cannot be changed
- [ ] An update and a return to the old version were practised once (9, 10)

## Only when payments are switched on

MoMo and bank transfer do not need a card service.

- [ ] `BILLING_COMPANY_NAME`, `BILLING_COMPANY_TIN`, `BILLING_MOMO_NUMBER` and `BILLING_BANK_ACCOUNT` are the real ones
- [ ] An accountant has said whether the DDVS invoice is enough, or whether an official tax invoice (EBM) is also needed
- [ ] One small real payment went through: reported, confirmed, plan opened, invoice correct
- [ ] Early-access plans were reviewed under Admin, Payments
- [ ] For cards only: the three `STRIPE_...` values, and a webhook test that arrived

## Settings that must not be changed

| Setting | Why |
|---|---|
| Redis `maxmemory-policy noeviction` | Any other policy may silently drop sign-in blocks and one-time codes |
| `SEED_DEMO_DATA: "false"` | Demo accounts must never exist on a real system |
| `REQUIRE_SUPER_ADMIN_MFA=true` | The platform administrator can approve institutions and change prices |
| The backend has no `ports:` in the compose file | A direct route would go around the limits in nginx |

## Sign-off

| Role | Name | Date |
|---|---|---|
| Owner | | |
| Person who runs the server | | |
