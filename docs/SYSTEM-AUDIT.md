# DDVS full-system audit — current status

**Original review:** code of `dvs-backend`, `dvs-frontend`, scripts, compose, CI, and docs · August 2026  
**This file:** living status after implementation. Last updated **22 August 2026**.

The original review listed **34 findings** and said nothing had been changed yet. That is no longer true. Use this page as the source of truth.

---

## Honest readiness

| Question | Answer |
|----------|--------|
| Local / demo | **Yes** |
| Production go-live (national trust) | **Not yet** |

The product is thoughtfully built. Core flows (register → approve → verify, RBAC, CSRF cookies, maker-checker, billing plumbing) are real. Public verify no longer trusts the URL. JWT `type=access` is enforced. Cookies/CSP/nginx are configured for same-origin. Refresh tokens rotate with server-side reuse detection (**H9**). Signing keys are still **not** KMS/HSM (**H7**).

**Fix first before trusting public verify in a real production domain:** smoke-test **H6** on the live host (cookies on `https://verify.rw`), then treat **H7** as a hard limit on crypto claims.

---

## What is already solid

- Cookie auth + double-submit CSRF for browser sessions; Bearer clients skip CSRF on purpose
- Production config refuses default secrets and requires Redis + MinIO
- Stamped PDFs not static-mounted; served through gated download/PDF routes
- Public verify outcomes: pending → NOT_FOUND; revoked / disputed / expired / issuer-suspended / storage-unavailable handled
- Maker-checker: only `institution_admin` can approve; stamp + sign on approve; creator cannot approve own row
- Password reset: hashed tokens, no email enumeration, prior unused tokens invalidated; forgot-password rate-limited
- Upload validation: size cap + PDF/image magic bytes
- Enrollment year bounds shared on create/edit/bulk
- Stripe webhook signature verification; checkout fulfill idempotent when paid
- Central frontend RBAC matrix shared by sidebar, mobile nav, and route guard
- Gate order password → terms is correct on the dashboard
- Windows local scripts + `docs/TROUBLESHOOTING.md` for day-to-day running
- CI runs migrations, pytest, lint, frontend build, and Docker image builds

---

## Easy (E1–E10)

| ID | Area | PROBLEM (original) | STATUS | What is true now |
|----|------|--------------------|--------|------------------|
| **E1** | Docs | README said Next 14 / React 18 | **Fixed** | Root README, frontend README, and TechStack.md say **Next 16 / React 19**. Billing and support tabs are documented. |
| **E2** | Docs | Future-Improvements marked shipped work as Pending | **Fixed** | Roadmap table matches the codebase (CI, `/institutions`, cookies, billing partial, alerts partial). |
| **E3** | UX | Auditor saw Students in header nav | **Fixed** | Header uses the same `manage_students` rule as the sidebar. |
| **E4** | UX | Bulk-approve progress bar was a fake timer | **Fixed** | No fake percentage ticks; wait for the real API result. |
| **E5** | UX | `/dashboard/terms?view=1` hid the agree form | **Fixed** | `view=1` only after terms are already agreed. |
| **E6** | Backend | CSRF exempt list had old `/student/auth/...` | **Fixed** | Exempt paths are `/api/v1/student-portal/otp/request` and `/otp/verify`. |
| **E7** | Backend | OTP/PIN used `==` | **Fixed** | `hmac.compare_digest` on OTP and PIN. |
| **E8** | Backend | Support emails escaped body only | **Fixed** | Dynamic HTML fields in those templates are escaped. |
| **E9** | Docs | `DATABASE_URL` used the word `POSTGRES_PASSWORD` | **Fixed** | `DEPLOYMENT.md` uses `${POSTGRES_USER}` / `${POSTGRES_PASSWORD}`. |
| **E10** | Docs | Frontend README said `csrf_token` is httpOnly | **Fixed** | Docs: access/refresh = httpOnly; `csrf_token` = readable by JS. |

---

## Medium (M1–M15)

| ID | Area | PROBLEM (original) | STATUS | What is true now |
|----|------|--------------------|--------|------------------|
| **M1** | Validation | Edit enrollment year allowed +10 | **Fixed** | Shared schema: enrollment max = currentYear+1; graduation max = +10. |
| **M2** | Auth | Wrong-portal login left cookies | **Fixed** | Role mismatch calls logout, clears cache, then shows the error. |
| **M3** | API URLs | Asset links used build-time `API_BASE` | **Fixed** | Browser calls use `resolveApiBase()` / shared asset helpers. |
| **M4** | CSP | Fake CIDR in `connect-src` | **Fixed** | Exact origins only. Extra LAN origins via `DDVS_CSP_CONNECT_ORIGINS`. |
| **M5** | UX | Billing missing on mobile | **Fixed** | Plan & Billing is on institution_admin dashboard nav (including mobile). |
| **M6** | Auth | Student logout cookie flags mismatched | **Fixed** | Delete uses the same httponly/samesite/secure/path as set. |
| **M7** | Privacy | OTP 404 enumerates emails; no forgot rate limit | **Override** | Forgot-password **is** rate-limited per IP and email. Student OTP **still returns 404** for unknown emails (product choice so the holder sees “not registered”). This **does** confirm whether an email exists. |
| **M8** | Verify | Storage failure reported TAMPERED | **Fixed** | Separate outcome: `STORAGE_UNAVAILABLE`. |
| **M9** | Verify | Duplicate verify skipped commit | **Fixed** | Mutations commit before the short-circuit. |
| **M10** | Secrets | PIN in query string | **Fixed** | PIN is POST body (`/verification/{id}/pin`). Proof PDF should not rely on `?token=` as the long-term design; keep an eye on remaining token query usage. |
| **M11** | Maker-checker | Self-approval allowed | **Fixed** | Approver cannot be the creator. |
| **M12** | Policy | Suspended issuer still VERIFIED | **Fixed** | Fail closed: `ISSUER_SUSPENDED`. |
| **M13** | Ops | Super-admin password re-hashed every restart | **Fixed** | Overwrite only if `FORCE_SUPER_ADMIN_PASSWORD_RESET=true`. |
| **M14** | Deploy | No Certbot bootstrap; no API :80 redirect | **Fixed in docs + nginx** | `infra/nginx/nginx.http-bootstrap.conf` + HTTP→HTTPS for `api.verify.rw`. **Not run on a live server.** |
| **M15** | Trust UX | EXPIRED/DISPUTED tone mismatch | **Fixed** | One matrix: VALID / NOT VALID / CHECK STATUS (`lib/verification-verdict.ts` + banner). |

---

## Hard (H1–H9)

| ID | Area | PROBLEM (original) | STATUS | What is true now |
|----|------|--------------------|--------|------------------|
| **H1** | Public verify | `?status=` skipped the API | **Fixed** | Detail page always calls the registry. Query status is not treated as truth. |
| **H2** | Auth tokens | Refresh JWT accepted as access | **Fixed** | `get_current_user` and student auth require `type == "access"`. |
| **H3** | Sessions | Tokens in JSON; no invalidate on password change | **Fixed** | Login JSON is cookie-oriented (no usable token dump for the browser). `password_changed_at` vs `iat` invalidates old access tokens. Logout is not a full server-side token denylist. |
| **H4** | Crypto | Hash-less signature could still be VERIFIED | **Fixed** | VERIFIED path requires stamped-hash binding. Empty-hash fallback removed. Older rows may still fail or need re-sign. |
| **H5** | Billing | Quotas shown but not enforced | **Fixed** | `assert_can_issue_document()` on issuance when `BILLING_CHARGES_ENABLED`. |
| **H6** | Prod cookies | `verify.rw` + `api.verify.rw` break host-only cookies | **Fixed in config** | Nginx proxies `https://verify.rw/api/` to the backend. Next.js rewrites `/api/v1` locally. **Not smoke-tested on a real domain.** |
| **H7** | Signing keys | One `SIGNING_KEY_PASSWORD` encrypts all institution keys | **Open** | Documented in SECURITY.md as a **pilot limit**. No KMS/HSM. Do not claim national-grade key isolation. |
| **H8** | Defense in depth | Middleware only checks cookie exists | **Partial** | Edge now rejects non-JWT-shaped cookies. It still does **not** verify signature, role, terms, or password-change. **API remains the real authorization.** |
| **H9** | Refresh tokens | No rotation or reuse detection | **Fixed** | `refresh_sessions` table tracks token families. Each refresh rotates the JWT and revokes the prior row; presenting a revoked token revokes the whole family. Logout and password change revoke sessions. Legacy tokens without `jti` still rotate (upgrade path). |

---

## Scoreboard

| Band | Fixed | Partial / override | Open |
|------|-------|--------------------|------|
| Easy | E1–E10 (10) | — | — |
| Medium | M1–M6, M8–M15 | M7 override | — |
| Hard | H1–H5, **H9** | H6, H8 | **H7** |

**34 original findings.** Remaining work that still blocks an honest “production trust” claim: **H7**, live **H6/M14** smoke test.

---

## What was not done well (honest)

1. **H7** — still one app-wide wrapping password for institution keys.  
2. **H8** — UI gates are still not authorization.  
3. **H6 / M14** — written in nginx/docs; not proven on `verify.rw`.  
4. **M7** — audit asked for anti-enumeration; product kept 404 so unknown student emails get a clear message.  
5. No full browser walkthrough of all 34 items after the last code pass.

---

## Suggested next steps

1. Smoke-test login, student OTP, public verify, PIN unlock, billing in the browser.  
2. Before production: issue TLS certs (M14), set `NEXT_PUBLIC_API_BASE_URL=https://verify.rw/api/v1`, retest cookies (H6).  
3. National-trust work: **H7** KMS/HSM for institution signing keys.

Related docs kept in sync with this status: `README.md`, `SECURITY.md`, `DEPLOYMENT.md`, `TechStack.md`, `Future-Improvements.md`, `dvs-frontend/README.md`.
