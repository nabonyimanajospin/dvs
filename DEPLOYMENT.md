# DDVS Production Deployment & Operational Guide

This document serves as the guide for deploying and operating the **Digital Document Verification System (DDVS)** in a secure production environment.

---

## 1. System Architecture

The DDVS production stack is composed of:
1. **Frontend**: Next.js App Router (React), compiled to static files and served with optimized rendering.
2. **Backend**: FastAPI (Python 3.12-slim) running in a hardened container under a non-root system user.
3. **Database**: PostgreSQL 16 for student profile storage, document records, signatures, and audit logs.
4. **Storage**: an S3-compatible object store (a managed bucket such as Cloudflare R2, Backblaze B2, AWS S3, Wasabi or DigitalOcean Spaces) for the PDFs and the daily audit anchors. The stack no longer runs its own storage server: MinIO stopped publishing Docker images, and a managed bucket survives losing the server and can use object lock. The local filesystem is for development only.
5. **Caching/Rate-limiting**: Redis or local in-memory fallback.
6. **Reverse Proxy / TLS**: Nginx serving as the edge router, SSL termination point, and static asset router.

---

## 2. Production Prerequisites

Ensure the target deployment server has the following configured:
* **Docker Engine** (version 20.10+) and **Docker Compose V2**.
* **Domain Names** (prefer same-origin for cookies — H6):
  * Public site: `verify.rw` (and `www.verify.rw`)
  * API: `https://verify.rw/api/` proxied to the backend (recommended)
  * Optional extra hostname: `api.verify.rw` (only if you also set shared cookie Domain and retest)
* **SSL Certificates**: TLS 1.3 certificates (e.g., Let's Encrypt / Certbot certificates configured on host `/etc/letsencrypt`).
* **SMTP Gateway**: An official email dispatch gateway (AWS SES, Mailgun, SendGrid) to send OTP and notice emails.

---

## 3. Environment Configuration (`.env`)

Create a secure `.env` file in the project root. Never commit this file to source control.

```ini
# Production environment indicator
ENV=production

# Security & Encryption Secrets
SECRET_KEY=generate-a-strong-64-character-random-hex-key-here
SIGNING_KEY_PASSWORD=strong-master-passphrase-to-encrypt-institution-keys

# Database configuration — copy from .env.production.example and fill real secrets.
# Compose interpolates ${POSTGRES_PASSWORD}; do not paste the word POSTGRES_PASSWORD into DATABASE_URL.
POSTGRES_USER=dvs_db_admin
POSTGRES_PASSWORD=use-a-highly-secure-password-here
DATABASE_URL=postgresql+psycopg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/dvs

# Super Admin Initial Credentials (Only used during first startup initialization)
SUPER_ADMIN_EMAIL=admin@verify.rw
SUPER_ADMIN_PASSWORD=change-me-immediately-after-first-login

# Base URLs
VERIFY_BASE_URL=https://verify.rw/verify
API_PREFIX=/api/v1
CORS_ORIGINS=["https://verify.rw"]

# SMTP Configuration (TLS/SSL)
SMTP_HOST=smtp.mailgun.org
SMTP_PORT=587
SMTP_USER=postmaster@verify.rw
SMTP_PASSWORD=smtp-gateway-password
SMTP_FROM=DDVS Verification <noreply@verify.rw>
SUPPORT_EMAIL=support@verify.rw

# Redis Caching (highly recommended for production rate-limiting)
REDIS_URL=redis://redis:6379/0

# Object Storage
UPLOAD_DIR=/app/storage
QR_DIR=/app/storage/qr
STAMPED_DIR=/app/storage/stamped
LOGO_DIR=/app/storage/logos
# Required in production: any S3-compatible storage (host name only, no https://; see .env.production.example).
# MINIO_ENDPOINT=<account-id>.r2.cloudflarestorage.com
# MINIO_SECURE=true
# MINIO_ACCESS_KEY=...
# MINIO_SECRET_KEY=...
# MINIO_BUCKET=dvs-storage

# Frontend (build-time / runtime)
# Prefer same-origin so cookies/CSRF stay on verify.rw (H6). Nginx proxies /api/ to the backend.
NEXT_PUBLIC_API_BASE_URL=https://verify.rw/api/v1
# Optional dedicated API host still works if you set Domain=.verify.rw cookies and retest all portals:
# NEXT_PUBLIC_API_BASE_URL=https://api.verify.rw/api/v1
```

---

### Optional: "Sign in with Google"
Off by default. When switched on, people who **already have** a DDVS account can sign in with the Google account that uses the same email; an account is never created this way, a suspended institution or disabled user is still refused, and anyone with two-step sign-in still has to enter their code. To switch it on:

1. In Google Cloud Console: **APIs and Services, Credentials, Create credentials, OAuth client ID, Web application**. Under **Authorised JavaScript origins** add your website address (for example `https://verify.example.org`, and `http://localhost:3000` for testing). There is no client secret to store.
2. Put the client ID in the server's `.env` as `GOOGLE_CLIENT_ID=...apps.googleusercontent.com`.
3. Rebuild the website image so the button appears: `docker compose -f docker-compose.prod.yml build frontend`, then `up -d`. The backend only needs a restart.
4. Check the admin console, **System & health, Connected services**: "Sign in with Google" should read available.

For local testing put the same ID in `dvs-backend/.env` (`GOOGLE_CLIENT_ID`) and `dvs-frontend/.env.local` (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`), then restart.

## 4. Deployment Steps

DDVS uses Docker Compose for orchestrating containers. Follow these steps to build and start the system:

### Step 0: TLS bootstrap (required before HTTPS vhosts)

`docker-compose.prod.yml` mounts `/etc/letsencrypt`. Those files **do not exist** until Certbot has issued certificates. If you start Nginx with the production SSL config first, Nginx will fail to boot.

1. Point DNS for `verify.rw`, `www.verify.rw`, and (optional) `api.verify.rw` at the server.
2. Issue certificates **before** enabling the SSL server blocks. Temporarily mount the HTTP-only config as Nginx `default.conf`:

```yaml
# in docker-compose.prod.yml nginx volumes, first boot only:
- ./infra/nginx/nginx.http-bootstrap.conf:/etc/nginx/conf.d/default.conf:ro
- certbot_webroot:/var/www/certbot
```

Then run Certbot against that HTTP server, for example:

```bash
certbot certonly --webroot -w /var/www/certbot \
  -d verify.rw -d www.verify.rw -d api.verify.rw
```

Or use `certbot certonly --standalone` on port 80 with compose Nginx stopped, then start the full stack.

3. Switch the volume back to `infra/nginx/nginx.conf` and confirm these files exist:

```text
/etc/letsencrypt/live/verify.rw/fullchain.pem
/etc/letsencrypt/live/verify.rw/privkey.pem
```

HTTP port 80 now redirects to HTTPS for both the public site and `api.verify.rw`. ACME renewals use `/.well-known/acme-challenge/`.

### Step 1: Deploy with Docker Compose
Run the production compose file to build and spawn services:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
This command:
1. Spawns the PostgreSQL container.
2. Builds the hardened multi-stage Python container and runs database migrations (`alembic upgrade head`) automatically prior to launching the FastAPI app as a non-root user.
3. Compiles the Next.js production build and starts the frontend server.
4. Launches Nginx to bind ports `80` and `443` for routing.

### Step 2: Verification of Service Health
Run the following to check if all containers are healthy:
```bash
docker compose -f docker-compose.prod.yml ps
```

Verify backend health by querying the health check endpoint:
```bash
curl -I https://api.verify.rw/health
```
Ensure it returns `HTTP/1.1 200 OK`. (API routes are under `/api/v1`; health is at root `/health`.)

---

## 5. Production Hardening & Best Practices

### A. KMS/HSM Key Management
* **Current Setup**: Institution private signing keys are encrypted using AES with a PBKDF2 derived key from `SIGNING_KEY_PASSWORD` and stored in the database.
* **Hardening Path**: In production, integrate HashiCorp Vault or AWS KMS. Modify `app/services/signing.py` to route Ed25519 signing queries directly to Vault’s Transit Secrets engine, ensuring the private keys never exist in application memory or the database.

### B. Database Backups
Schedule daily database snapshots using `pg_dump`. Set up a cron task on the host machine:
```bash
#!/bin/bash
BACKUP_DIR="/var/backups/dvs"
FILENAME="$BACKUP_DIR/dvs-db-$(date +%Y%m%d).sql.gz"
mkdir -p "$BACKUP_DIR"
docker compose -f /path/to/dvs-project/docker-compose.prod.yml exec -t postgres pg_dump -U dvs_db_admin dvs | gzip > "$FILENAME"
# Sync backup to offsite secure cold storage (S3 glacier, etc.)
aws s3 cp "$FILENAME" s3://dvs-production-backups/database/
```

### C. Rate-Limiting & DDOS Mitigation
* **Backend limits**: Ensure Redis rate-limiting is active (`REDIS_URL` configured). This blocks brute force document queries and OTP requests.
* **Edge limits**: Configure Nginx or Cloudflare at the DNS level to rate-limit endpoints:
  * `/api/v1/verification/*/otp/request` -> Max 5 per minute per IP.
  * `/api/v1/documents/*/dispute` -> Max 3 per hour per IP.

### D. Audit Log Sealing
* Every write or verification log is saved to the database.
* The system utilizes hash-chaining to make the audit log tamper-evident. Run database log integrity verifications regularly to detect any unauthorized database direct writes.

### E. What is stored, and how much disk it needs
| What | Where in production | Size |
|---|---|---|
| The PDFs (the original and the stamped copy that carries the QR code) | The S3-compatible bucket, **not** the server's disk | The bulk of the space |
| Records, file fingerprints (hashes) and signatures | PostgreSQL on the server | Small: a document record is a few KB |
| QR code images | Not stored: drawn on demand from the document's address, and a copy is stamped inside the PDF | Almost nothing |
| Audit log and verification history | PostgreSQL | Small, grows with every action |

Rough planning figures (estimates, not measurements: real files vary, scanned certificates are larger): budget **0.5 to 2 MB per document** for the two PDFs. That is roughly 5 to 20 GB for 10,000 documents and 50 to 200 GB for 100,000, all in the bucket. The database for 100,000 documents is only a few hundred MB. Bucket storage is cheap per GB; check your provider's current price.

Two things do use server disk: **backups** (the nightly script copies the database and the files; it keeps 7 days locally, so give the off-site bucket its own retention rule) and **logs** (the watchdog warns when the disk passes 90% full). A "hashes only" mode, keeping no PDFs, is possible but would remove the holder's PDF download, the public Official PDF link and the institution's stored-file tamper check; it is not built.

### F. Optional: limit the administrator console to known addresses
Two-step sign-in (required for the platform administrator in production) is the main protection. If the people who run the platform always work from a few fixed addresses (an office, a VPN), you can add a second lock in nginx so the console and its API do not answer anyone else. Do not do this if administrators travel or use mobile data, because their address changes and they would be locked out.

In `infra/nginx/nginx.conf`, inside the HTTPS `server` block, add these next to the existing `location /api/` rule (replace the example addresses with yours, and keep your own address in the list before you reload):

```nginx
location ^~ /dvs-admin {
    allow 203.0.113.10;
    allow 198.51.100.0/24;
    deny all;
    proxy_pass http://frontend:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location ^~ /api/v1/admin/ {
    allow 203.0.113.10;
    allow 198.51.100.0/24;
    deny all;
    limit_req zone=api burst=50 nodelay;
    proxy_pass http://backend:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 52m;
    proxy_read_timeout 120s;
}
```

The `proxy_set_header` lines are copied from the existing `location /` and `location /api/` blocks; they must stay (the backend trusts `X-Forwarded-For` only from nginx, see `docs/PROXY-TRUST-CHAIN.md`). The `/dvs-admin` page is only the sign-in screen for the platform administrator; the console itself is `/admin`, so add the same `allow` and `deny` lines for `location ^~ /admin` if you want that locked too.

Then `docker compose -f docker-compose.prod.yml exec nginx nginx -t` (must say "syntax is ok") and `... exec nginx nginx -s reload`. If you are locked out, remove the two blocks on the server and reload.
