# DDVS full-system audit

**Date:** August 2026  
**Scope:** Backend, frontend, verify, auth, billing, validations, docs, deploy

---

## Fix status (implemented this round)

Most critical/high/medium/easy code items below were **fixed in the codebase**.  
Still open on purpose: **H6** (hosting cookie topology), **H7** (KMS/HSM), **H8** (edge session gate), **H9** (refresh rotation), plus some ops/doc polish.

| Fixed | Still open |
|-------|------------|
| H1, H2, H3, H4, H5 | H6, H7, H8, H9 |
| M1–M3, M5–M13 | M4, M14 (ops), M15 (partial) |
| E1, E3–E8 | E2, E9, E10 (docs polish) |

---

## Ready?

| Question | Answer |
|----------|--------|
| Local / demo use | **Yes — stronger after this fix round** |
| Production go-live (national trust) | **Not yet** — finish H6 hosting choice + ops runbook |

---

## What is already solid

- Cookie auth + double-submit CSRF for browser sessions
- Production config refuses default secrets and requires Redis + MinIO
- Stamped PDFs not static-mounted; served through gated routes
- Public verify outcomes: pending → NOT_FOUND; revoked / disputed / expired handled
- Maker-checker: only institution_admin can approve; stamp + sign on approve
- Password reset: hashed tokens, no email enumeration
- Upload validation: size cap + PDF/image magic bytes
- Stripe webhook signature verification; checkout fulfill idempotent when paid
- Central frontend RBAC matrix
- Gate order password → terms is correct
- Windows local scripts + TROUBLESHOOTING are strong
- CI runs migrations, pytest, lint, frontend build, Docker builds

---

## Easy fixes

| ID | Area | Severity | PROBLEM | ANSWER | Status |
|----|------|----------|---------|--------|--------|
| E1 | Docs | Low | README said Next 14 / React 18 | Update to Next 16 / React 19 | **Fixed** |
| E2 | Docs | Low | Future-Improvements status drift | Reconcile roadmap table | Open |
| E3 | UX | Low | Auditor saw Students link | Gate by manage_students | **Fixed** |
| E4 | UX | Low | Fake bulk-approve progress | Remove timer; show real result | **Fixed** |
| E5 | UX | Low | terms?view=1 hid agree form | Only view=1 after agreed; finally loading | **Fixed** |
| E6 | Backend | Low | Stale CSRF student paths | Use /student-portal/... | **Fixed** |
| E7 | Backend | Low | OTP/PIN plain equality | hmac.compare_digest | **Fixed** |
| E8 | Backend | Low | Support email fields unescaped | Escape all HTML fields | **Fixed** |
| E9 | Docs | Low | DEPLOYMENT DATABASE_URL typo | Use ${POSTGRES_PASSWORD} | Open |
| E10 | Docs | Low | Frontend README csrf httpOnly claim | Document readable CSRF cookie | Open |

---

## Medium fixes

| ID | Area | Severity | PROBLEM | ANSWER | Status |
|----|------|----------|---------|--------|--------|
| M1 | Validation | Medium | Edit enrollment year +10 vs backend +1 | Shared max = currentYear+1 | **Fixed** |
| M2 | Auth | Medium | Wrong-portal login left cookies | Logout + clear on mismatch | **Fixed** |
| M3 | API URLs | Medium | Static API_BASE broke LAN links | resolveApiBase everywhere | **Fixed** |
| M4 | CSP | Medium | Fake CIDR in CSP | Exact origins from env | Open / deploy carefully |
| M5 | UX | Medium | Billing hard to find on mobile | Added to dashboard nav | **Fixed** |
| M6 | Auth | Medium | Student logout cookie flags | Match set_cookie flags | **Fixed** |
| M7 | Privacy | Medium | OTP email enumeration; no forgot rate limit | Generic OTP response + rate limit | **Fixed** |
| M8 | Verify | Medium | Storage errors → TAMPERED | STORAGE_UNAVAILABLE | **Fixed** |
| M9 | Verify | Medium | Duplicate window skipped commit | Commit before short-circuit | **Fixed** |
| M10 | Secrets | Medium | PIN in query string | POST /verification/{id}/pin | **Fixed** |
| M11 | Maker-checker | Medium | Self-approval allowed | Block creator == approver | **Fixed** |
| M12 | Policy | Medium | Suspended issuer still VERIFIED | ISSUER_SUSPENDED fail closed | **Fixed** |
| M13 | Ops | Medium | Super-admin password reset every restart | Only if FORCE_SUPER_ADMIN_PASSWORD_RESET | **Fixed** |
| M14 | Deploy | Medium | TLS bootstrap missing | Document Certbot + redirects | Open |
| M15 | Trust UX | Medium | Verdict tone inconsistency | Banner + status config updated | Partial |

---

## Hard / must-think-through

| ID | Area | Severity | PROBLEM | ANSWER | Status |
|----|------|----------|---------|--------|--------|
| H1 | Public verify | Critical | URL ?status= skipped API | Always call registry | **Fixed** |
| H2 | Auth tokens | High | Refresh JWT usable as access | Require type=access | **Fixed** |
| H3 | Sessions | High | Tokens in JSON; no revoke on password change | Cookie-only body + iat vs password_changed_at | **Fixed** |
| H4 | Crypto trust | High | Hash-less signature fallback | Removed from VERIFIED path | **Fixed** |
| H5 | Billing | High | Quotas not enforced | assert_can_issue_document when charges on | **Fixed** |
| H6 | Prod cookies | Critical | Split-domain cookies break | Same-origin /api proxy (see SECURITY.md) | Open |
| H7 | Signing keys | Critical | Single SIGNING_KEY_PASSWORD | KMS/HSM plan (documented) | Open |
| H8 | Defense in depth | High | Client-only RBAC gates | API is source of truth; optional edge JWT later | Open |
| H9 | Refresh tokens | High | No rotation / reuse detection | Server-side refresh sessions | Open |

---

## Suggested next steps

1. Restart backend + frontend and smoke-test login, verify, PIN unlock, billing page.  
2. Decide **H6** hosting model before production.  
3. Commit and push when you are happy with the fixes.

---

*Original audit: PROBLEM + ANSWER only. Implementation status added after the fix round.*
