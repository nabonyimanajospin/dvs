# Deploying DDVS

This is the one guide for putting DDVS on a server and keeping it running. Work through it from top to bottom, then tick off
[PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md). Every setting is explained in [.env.production.example](.env.production.example).

**What has been tried (2026-12-27).** The nginx files were run with the real nginx program and a test domain, and the compose file was
read by the real `docker compose` program. The complete stack has **not** yet been started on a real server. Expect to
correct something the first time, and do it before any real certificate is issued.

## 1. What runs where

```text
Internet ─ 80/443 ─► nginx ─┬─► frontend (the website)
                            └─► backend (the API) ─┬─► postgres (records, signatures, audit log)
                                                   ├─► redis (codes, limits)
                                                   ├─► your storage bucket (the PDFs)      outside the server
                                                   └─► your email service                  outside the server
```

Only nginx can be reached from outside. The website and the API share one address, so that sign-in cookies work.

## 2. What you need first

| Need | Notes |
|---|---|
| A Linux server | Ubuntu 24.04 is a good choice. The containers may use up to about 3 GB of memory together, and building the website needs some too, so take at least 4 GB of memory, 2 processors and 40 GB of disk |
| A domain name | **Choose it carefully.** It is printed inside the QR code of every document you issue |
| An email service | Any SMTP service: Brevo, SendGrid, AWS SES. Sign-in codes and notices depend on it |
| A storage bucket | Any S3-compatible service: Cloudflare R2, Backblaze B2, AWS S3. Create the bucket, and a key limited to that bucket |
| A second bucket for backups | With Object Lock. See [docs/BACKUP-RESTORE-DRILL.md](docs/BACKUP-RESTORE-DRILL.md) |

## 3. Prepare the server

**DNS.** At your domain provider, create these records pointing to the server's address: `A` for the domain, `A` for `www.`, and, only if other systems
will use the API directly, `A` for `api.`. Wait until `ping <your-domain>` shows the server's address.

**Firewall.** Open only 22 (SSH), 80 and 443:

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
```

Use an SSH key instead of a password, and install security updates automatically (`sudo apt install unattended-upgrades`).

**Programs.** Install Docker Engine with the Compose plugin from Docker's own instructions, then `sudo apt install certbot git`.

**The project:**

```bash
sudo mkdir -p /opt/dvs /var/www/certbot && sudo chown "$USER" /opt/dvs
git clone <your-repository-address> /opt/dvs && cd /opt/dvs
```

## 4. Fill in the settings

```bash
cp .env.production.example .env && chmod 600 .env
```

Open `.env` and replace every value in `<angle brackets>`. The comments show the command that makes each secret. Three things matter most:

* **`DDVS_DOMAIN`** is the only place where you write the domain, for example `verify.example.org`. Leave the lines that use `${DDVS_DOMAIN}` as they are.
* **Keep a copy of the secrets away from the server**, in a password manager and on paper. Without `SIGNING_KEY_PASSWORD` (and `KMS_MASTER_KEY`, if you set it)
  no institution can sign again, and without `AUDIT_HMAC_KEY` the audit log cannot be checked. **Never change** them casually once documents exist.
* **Email.** At the email service, verify your domain and add the SPF, DKIM and DMARC records it gives you. Otherwise codes land in spam.

Check that nothing is missing. This must print no warning and no error:

```bash
docker compose -f docker-compose.prod.yml config --quiet
```

The API refuses to start with weak, missing or example secrets, and says which one.

## 5. First start, and the certificate

nginx cannot start with HTTPS before a certificate exists, so the first start uses a small HTTP-only configuration.

```bash
# 1. Build and start everything with the temporary nginx configuration (some minutes the first time)
DDVS_NGINX_CONF=nginx.http-bootstrap.conf docker compose -f docker-compose.prod.yml up -d --build

# 2. Get the certificate. Name only addresses that have a DNS record; add "-d api.<your-domain>" if you created it
sudo certbot certonly --webroot -w /var/www/certbot --cert-name <your-domain> -d <your-domain> -d www.<your-domain>

# 3. Switch nginx to HTTPS
docker compose -f docker-compose.prod.yml up -d nginx
```

`--cert-name` matters: nginx looks in `/etc/letsencrypt/live/<your-domain>/`.

**Renewal.** certbot renews by itself, but nginx must be told. Create `/etc/letsencrypt/renewal-hooks/deploy/ddvs.sh`:

```bash
#!/bin/sh
cd /opt/dvs && docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload
```

```bash
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/ddvs.sh && sudo certbot renew --dry-run
```

The dry run must succeed. It proves that the renewal in two months will work.

## 6. Check that it works

```bash
docker compose -f docker-compose.prod.yml ps          # all five "healthy" or "running"
curl https://<your-domain>/health                      # answers 200
```

Then attack the running system from outside, from your own computer with the project and Python installed. It must end without a failure:

```bash
python scripts/security_probe.py --backend https://<your-domain> --production
```

## 7. First sign-in

1. Open `https://<your-domain>/dvs-admin` and sign in with `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`.
2. You are asked to turn on two-step sign-in. Keep the 10 recovery codes away from your phone.
3. Change the password. The one in `.env` is used only to create the account the first time.
4. Open **System & health**. Email, storage and Redis must all be connected. Send yourself the test email.
5. Create a test institution, issue one document, scan its QR code with a phone, then withdraw the document.

If you are ever locked out: [docs/BREAK_GLASS.md](docs/BREAK_GLASS.md). Inside the containers the command starts with
`docker compose -f docker-compose.prod.yml exec backend python scripts/reset_super_admin_password.py`.

## 8. Backups, before the first real document

Follow [docs/BACKUP-RESTORE-DRILL.md](docs/BACKUP-RESTORE-DRILL.md): the bucket, the encryption key, the nightly job, and **one restore drill**.
A backup that was never restored is only a hope. Then set up the alerts: [docs/MONITORING.md](docs/MONITORING.md).

## 9. Updating

```bash
cd /opt/dvs
./infra/backup/backup.sh                                                  # 1. a fresh backup
git rev-parse HEAD | tee -a ~/ddvs-versions.txt                           # 2. note the version you leave
git fetch && git checkout <new version>                                   # 3. the new code
docker compose -f docker-compose.prod.yml up -d --build                   # 4. database changes run by themselves
docker compose -f docker-compose.prod.yml restart nginx                   # 5. nginx must find the new containers
```

Repeat the checks of section 6. There is a short interruption; choose a quiet hour and turn on maintenance mode (System & health) first.

## 10. Going back

**If the update did not change the database** (no new file in `dvs-backend/alembic/versions/` between the two versions):

```bash
git checkout <old version> && docker compose -f docker-compose.prod.yml up -d --build && docker compose -f docker-compose.prod.yml restart nginx
```

**If it did change the database**, first undo the change while the **new** version still runs, because only the new version knows how:

```bash
docker compose -f docker-compose.prod.yml exec backend alembic current                    # where you are
docker compose -f docker-compose.prod.yml exec backend alembic downgrade <old revision>
```

then go back as above. Read the migration first: some changes delete data when undone. If in doubt, restore the backup from step 1 of the update instead.
Never delete documents or audit entries to "make it work".

## 11. Good to know

### What is stored, and how much disk it needs

| What | Where in production | Size |
|---|---|---|
| The PDFs (the original and the stamped copy that carries the QR code) | The S3-compatible bucket, **not** the server's disk | The bulk of the space |
| Records, file fingerprints (hashes) and signatures | PostgreSQL on the server | Small: a document record is a few KB |
| QR code images | Not stored: drawn on demand from the document's address, and a copy is stamped inside the PDF | Almost nothing |
| Audit log and verification history | PostgreSQL | Small, grows with every action |

Rough planning figures (estimates, not measurements: real files vary, scanned certificates are larger): budget **0.5 to 2 MB per document** for the two PDFs. That is roughly 5 to 20 GB for 10,000 documents and 50 to 200 GB for 100,000, all in the bucket. The database for 100,000 documents is only a few hundred MB. Bucket storage is cheap per GB; check your provider's current price.

Two things do use server disk: **backups** (the nightly script copies the database and the files; it keeps 7 days locally, so give the off-site bucket its own retention rule) and **logs** (the watchdog warns when the disk passes 90% full). A "hashes only" mode, keeping no PDFs, is possible but would remove the holder's PDF download, the public Official PDF link and the institution's stored-file tamper check; it is not built.

### Keys

Each institution's signing key is encrypted before it is stored in the database. `KMS_PROVIDER=envelope` (the default) uses the secrets in
`.env`; `KMS_PROVIDER=aws` uses AWS KMS, so that a stolen database and `.env` together are still not enough.

### Limits

nginx limits each internet address, and the API has its own limits for sign-in, codes and checks. A whole office or campus can share one
address, so do not make the numbers in `infra/nginx/nginx.conf` smaller without a reason.

### Optional: "Sign in with Google"
Off by default. When switched on, people who **already have** a DDVS account can sign in with the Google account that uses the same email; an account is never created this way, a suspended institution or disabled user is still refused, and anyone with two-step sign-in still has to enter their code. To switch it on:

1. In Google Cloud Console: **APIs and Services, Credentials, Create credentials, OAuth client ID, Web application**. Under **Authorised JavaScript origins** add your website address (for example `https://verify.example.org`, and `http://localhost:3000` for testing). There is no client secret to store.
2. Put the client ID in the server's `.env` as `GOOGLE_CLIENT_ID=...apps.googleusercontent.com`.
3. Rebuild the website image so the button appears: `docker compose -f docker-compose.prod.yml build frontend`, then `up -d`. The backend only needs a restart.
4. Check the admin console, **System & health, Connected services**: "Sign in with Google" should read available.

For local testing put the same ID in `dvs-backend/.env` (`GOOGLE_CLIENT_ID`) and `dvs-frontend/.env.local` (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`), then restart.

### Optional: limit the administrator console to known addresses

Two-step sign-in (required for the platform administrator in production) is the main protection. If the people who run the platform always work from a few fixed addresses (an office, a VPN), you can add a second lock in nginx so the console and its API do not answer anyone else. Do not do this if administrators travel or use mobile data, because their address changes and they would be locked out.

In `infra/nginx/nginx.conf`, inside the first HTTPS `server` block, add these next to the existing `location /api/` rule (replace the example addresses with yours, and keep your own address in the list before you reload):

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

Then recreate nginx (`docker compose -f docker-compose.prod.yml up -d --force-recreate nginx`): the file is a template that is read when the container starts, so a plain reload is not enough. If you are locked out, remove the blocks on the server and do it again.
