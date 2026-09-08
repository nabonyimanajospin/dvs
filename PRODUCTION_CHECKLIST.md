# DVS Production Deployment Checklist

This checklist ensures the system is secure and production-ready before going live.

## 🔴 CRITICAL - Must Complete Before Production

### Secrets & Credentials
- [ ] **SECRET_KEY** — Generate using `python -c "import secrets; print(secrets.token_urlsafe(32))"`
  - Current value must NOT be `"change-me"` or default
  - Set in `.env`: `SECRET_KEY=your-generated-value`
  
- [ ] **SUPER_ADMIN_PASSWORD** — Create strong unique password
  - Minimum 16 characters with mixed case, numbers, and symbols
  - Never reuse a default or demo password
  - Set in `.env`: `SUPER_ADMIN_PASSWORD=your-unique-password`
  
- [ ] **SIGNING_KEY_PASSWORD** — Generate using `python -c "import secrets; print(secrets.token_urlsafe(24))"`
  - Used to encrypt document signing keys
  - Must be different from SECRET_KEY
  - Set in `.env`: `SIGNING_KEY_PASSWORD=your-generated-value`

### Environment Configuration
- [ ] **ENV** set to `"production"` in `.env`
  - Enables mandatory secret validation on startup
  - `ENV=production`
  
- [ ] **SEED_DEMO_DATA** set to `false` in `.env`
  - Prevents demo users and institutions from being created
  - `SEED_DEMO_DATA=false`

### Database
- [ ] **DATABASE_URL** points to production PostgreSQL instance
  - Use strong, unique database password
  - Database URL format: `postgresql://user:password@host:5432/dbname`
  - **NOT** `postgresql+psycopg://` for production (use plain postgresql)
  - [ ] Database backups configured and tested
  - [ ] Connection pooling configured (DB_POOL_SIZE, DB_MAX_OVERFLOW)
  - [ ] Database migrations run successfully (`alembic upgrade head`)

### Storage
- [ ] **MINIO_ENDPOINT** configured (AWS S3 or compatible MinIO server)
  - Production S3 URL or MinIO cluster endpoint
  - Example: `https://s3.amazonaws.com` or `https://minio.example.com:9000`
  
- [ ] **MINIO_ACCESS_KEY** set to production credentials
  - Use IAM role or separate service account credentials
  - Rotate from any development values
  
- [ ] **MINIO_SECRET_KEY** set to production credentials
  - Same as MINIO_ACCESS_KEY — must be unique to production
  
- [ ] **MINIO_SECURE** set to `true` in production
  - Enables TLS for storage connection
  
- [ ] **MINIO_BUCKET** verified to exist in production S3/MinIO
  - Bucket must have proper permissions set
  - Test upload/download operations work correctly

### Redis & Caching
- [ ] **REDIS_URL** configured for production Redis instance
  - Format: `redis://user:password@host:6379/0`
  - Use Redis AUTH for security
  - Production Redis must have:
    - [ ] Persistence enabled (RDB or AOF)
    - [ ] Replication or cluster configured for HA
    - [ ] Maxmemory policy set to `allkeys-lru` or `volatile-lru`
    - [ ] Eviction policy tested under load

### Email
- [ ] **SMTP_HOST**, **SMTP_PORT**, **SMTP_USER**, **SMTP_PASSWORD** configured
  - Test email sending works: check `/docs` health endpoint includes email service
  - Use strong, unique SMTP password
  - For Gmail: use App Passwords, not account password
  
- [ ] **SMTP_FROM** set to production email sender
  - Should be a no-reply address or official DVS sender
  
- [ ] **SUPPORT_EMAIL** set to monitored inbox
  - Staff will respond to verification disputes and support requests

### Billing (if enabled)
- [ ] **BILLING_CHARGES_ENABLED** only `true` if Stripe configured
  - [ ] **STRIPE_SECRET_KEY** set to production secret key
    - Obtain from Stripe production environment
    - Different from test/development keys
    
  - [ ] **STRIPE_PUBLISHABLE_KEY** set to production key
    - Available publicly, but paired with production SECRET_KEY
    
  - [ ] **STRIPE_WEBHOOK_SECRET** configured
    - Set in Stripe dashboard webhook settings
    - Test webhook reception works
    - Production API keys only (never test keys)

### Monitoring & Logging
- [ ] **SENTRY_DSN** configured for production error tracking (if using Sentry)
  - Use production DSN, not development/staging
  - Test error reporting works by triggering a 500 error
  
- [ ] Logging level appropriate for production
  - Should be `INFO` or `WARNING`, not `DEBUG`
  - Check `app/core/logging_config.py`

---

## 🟡 HIGH PRIORITY - Strongly Recommended

### Security Headers
- [ ] TLS/HTTPS enforced
  - All production endpoints must use HTTPS only
  - HSTS header enabled (auto-set when `ENV=production`)
  - Certificate validity checked (not self-signed in production)
  - Certificate renewal monitoring configured
  
- [ ] CORS correctly configured
  - `CORS_ORIGINS` in config contains only production frontend URL
  - Not `"*"` or `"localhost"`
  - Review [app/core/config.py](app/core/config.py#L26-L36)

### API Security
- [ ] Rate limiting verified working
  - Verification endpoint: 45 requests/60s per IP
  - OTP requests: 3 requests/900s per email
  - Public stats/institutions: 30 requests/60s per IP
  - Test by exceeding limits: should get 429 response
  
- [ ] CSRF protection enabled
  - Token-based CSRF for authenticated endpoints
  - Cookies set with `SameSite=Strict` in production
  - Review [tests/test_auth_csrf.py](tests/test_auth_csrf.py)

### Data Validation
- [ ] Input validation comprehensive
  - File uploads restricted to PDF only
  - File size limits enforced
  - Field lengths validated
  - See [test_upload_validation.py](tests/test_upload_validation.py)
  
- [ ] Error messages don't expose implementation details
  - Validation errors hidden in production (generic message only)
  - 500 errors logged, not exposed to client
  - See [app/core/exceptions.py](app/core/exceptions.py)

### Access Control
- [ ] Role-based access control (RBAC) verified
  - Institution staff can only access own institution documents
  - Super admin can access all institutions
  - Auditors can view but not modify
  - Students can only access own documents
  - Test with multiple roles: see [tests/](tests/)
  
- [ ] Multi-institution isolation tested
  - Documents from Institution A not visible to Institution B staff
  - Students from Institution A can't access Institution B documents
  - Audit logs filtered by institution

### Document Security
- [ ] Digital signatures verified
  - All active documents have valid signature
  - Signature verification works on public `/verify` endpoint
  - Test: [tests/test_verification_service.py](tests/test_verification_service.py)
  
- [ ] Stamped PDF integrity
  - QR codes embedded and functional
  - Hash verification prevents tampering
  - Tampered documents rejected by verification
  
- [ ] Public document IDs unguessable
  - IDs are ULIDv7-based (not sequential)
  - See [app/services/document_service.py](app/services/document_service.py)

### Database
- [ ] Backups automated and tested
  - Daily backups scheduled
  - Backup recovery tested monthly
  - Backups stored in secure location (encrypted)
  
- [ ] Audit logs immutable and complete
  - All sensitive actions logged
  - Audit chain hash verified
  - See [tests/test_p0_p1_fixes.py](tests/test_p0_p1_fixes.py) for verification

---

## 🟠 MEDIUM PRIORITY - Recommended

### Infrastructure
- [ ] Load balancing configured
  - Multiple backend instances running behind load balancer
  - Health check endpoint: `GET /health/detailed`
  - Session affinity may be needed for token refresh
  
- [ ] Auto-scaling policies defined
  - CPU/memory thresholds for scaling
  - Min/max instance counts appropriate for expected load
  
- [ ] Monitoring & alerting
  - CPU, memory, disk usage monitored
  - Database query performance monitored
  - API response times tracked
  - Error rate alerts configured

### Performance
- [ ] Database indexes created
  - See [dvs-backend/alembic/versions/](dvs-backend/alembic/versions/)
  - Index on `public_document_id`, `institution_id`, `status`, `created_at`
  
- [ ] Caching strategy in place
  - Public stats cached (60s)
  - Institution lists cached
  - Verification results deduplicated within 60s
  
- [ ] Load testing passed
  - Verified system handles expected peak load
  - Response times acceptable under load
  - Database connection pool doesn't exhaust

### Operations
- [ ] Runbooks created for common operations
  - How to scale up/down
  - How to rotate secrets
  - How to recover from database failure
  - How to backup and restore
  
- [ ] Deployment process documented
  - Step-by-step instructions in [DEPLOYMENT.md](DEPLOYMENT.md)
  - Rollback procedure defined
  - Zero-downtime deployment tested
  
- [ ] Incident response plan
  - Who to contact for different incident types
  - Escalation procedures
  - Runbook for common incidents

---

## 🔵 LOW PRIORITY - Optional

### Documentation
- [ ] API documentation reviewed
  - Accessible at `/docs` endpoint
  - All endpoints documented
  - Example requests/responses accurate
  
- [ ] User guides created
  - Institution staff onboarding
  - Document registration process
  - Student portal usage
  - Admin panel usage

### Testing
- [ ] Penetration testing completed
  - SQL injection tests passed
  - XSS vulnerability tests passed
  - CSRF vulnerability tests passed
  
- [ ] Accessibility testing
  - WCAG 2.1 AA compliance verified for frontend
  - Keyboard navigation works
  - Screen reader compatibility checked

---

## Pre-Deployment Verification

Run these commands before deploying:

```bash
# 1. Verify secrets are configured (in production branch/environment)
python -c "from app.core.config import settings; print('Secrets validated')"

# 2. Run full test suite
python -m pytest tests/ -v

# 3. Check all migrations applied
alembic current
alembic heads

# 4. Verify no hardcoded secrets or debug code
grep -r "change-me" . --include="*.py" --exclude-dir=venv
grep -r "TODO" . --include="*.py" --exclude-dir=venv
grep -r "DEBUG" . --include="*.py" --exclude-dir=venv

# 5. Start backend in production mode
ENV=production python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# 6. Verify health endpoint (should show all services OK)
curl https://your-api.example.com/health/detailed
```

---

## Post-Deployment Verification

After deployment, verify:

- [ ] All endpoints accessible at production URL
- [ ] HTTPS working (no mixed content warnings)
- [ ] Sentry/monitoring receiving events
- [ ] Email sending working (check admin inbox for receipts)
- [ ] Database backups running
- [ ] All critical background jobs running
- [ ] Rate limiting working (test with multiple rapid requests)
- [ ] Document verification working end-to-end
  1. Register institution
  2. Create document
  3. Approve document
  4. Verify on public endpoint
  5. QR code scans correctly

---

## Sign-Off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Backend Lead | | | |
| DevOps Lead | | | |
| Security Lead | | | |
| Product Lead | | | |

Once all items complete and all roles sign off, the system is approved for production deployment.
