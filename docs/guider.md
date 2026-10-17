# DDVS Upgrade Guider

> **How to use this file.** Give this whole file to a highly capable AI engineer that has access to the repository.
> It is a *briefing and an operating contract*, not a feature list. It tells the AI what the system is, what must never
> be broken, how to judge each part, in which order to work, and how to report. Read it fully before touching anything.
>
> **Read section 16 (Status log) first.** Work has already happened since this guide was first written: the issuing flow
> was ported from the prototype, blank-PDF and quota protections were added, and the account menu, Usage page and
> announcement audiences exist. Section 16 says exactly what is done, where the code is, what is deliberately *not*
> done, and what the owner has decided. Where this guide and section 16 disagree, section 16 is newer and wins.
>
> When this document is loaded for a **fresh audit**, start ONLY on Batch 0 (B0). Do NOT touch code, do NOT plan later batches, and do NOT attempt to solve B1–B12 in the first turn. Finish B0, present the B0 Findings Report, and stop execution to wait for the owner's response. (When the owner gives a direct instruction for a named piece of work, as happened on 2026-10-17, do that work and record it in section 16.)

---

## 0. The one sentence that governs everything

**This is NOT a new project. DDVS already exists, mostly works, and looks professional. Your job is to UPGRADE it, one
batch at a time, until it is production-ready and among the best document-verification systems in the world.
Never delete the system. Never "start over". Never rebuild something that already works.**

Repeat this to yourself at the start of every batch and before every change:

1. *Is this already good and no improvement I see that U can improve on it? Then I only verify it, record the evidence, and leave it alone.*
2. *Is it broken, weak, risky, confusing or slow? Then I propose a targeted fix and wait for consent.*
3. *Is it missing? Then I propose it with reasons, and wait for consent.*

---

## 1. Operating contract (non-negotiable)

### 1.1 The loop for every batch

```
READ  →  CHECK  →  REPORT FINDINGS  →  PROPOSE  →  WAIT FOR CONSENT  →  CHANGE  →  VERIFY  →  REPORT DONE  →  NEXT BATCH
```

* **READ** the real code, the real database schema and the real running screens. Do not rely on memory, on this file, or on
  older documents in `docs/`. Older documents can be stale or wrong; if they disagree with the code, the code wins and you
  say so.
* **CHECK** by *running* things: tests, the app in a browser, API calls without credentials, database queries. "I read the
  code and it looks fine" is not a check.
* **REPORT FINDINGS** before changing anything (format in section 12).
* **PROPOSE** every change with: what, why, what it touches, risk, how you will test it, how to undo it.
  * **Plain format rule for proposals:** Anything which is to be proposed must be written in a plain, clear format so the owner will be knowing and understanding what is being proposed or requested fully, not in dense technical jargon. Explain the change in real-world terms: what changes on the screen or in behavior, why it is needed, and the direct benefit before asking for consent.
* **WAIT FOR CONSENT.** The owner answers per proposal. Silence is not consent. Do not batch several unapproved ideas into
  one commit.
  * Waiting for consent means: after presenting your PROPOSALS table (labeled P1, P2, P3...), you must end your response completely. Do not call file-edit tools or make commits until the user explicitly replies in chat approving specific proposal numbers.
* **CHANGE** only what was approved. Small commits, plain-English messages grouped by purpose.
* **VERIFY** with tests *and* with the screen. Then report done, with proof (commands run, results, screenshots).
* **Never start batch N+1 until batch N has been reported done and the owner says go.**

### 1.2 Evidence tags (use them in every report)

Every claim you make carries one tag. No tag, no claim.

| Tag | Meaning |
|---|---|
| **[VERIFIED]** | You ran it / saw it / queried it in this session. State how. |
| **[CODE]** | You read it in the code but did not run it. |
| **[DOC]** | Only a document says so. Treat as unproven. |
| **[ASSUMED]** | You are guessing. Say what would confirm it. |
| **[UNKNOWN]** | You could not find out. Say what is needed. |

### 1.3 What "already done and good" means

When something is good, **do not ask for it to be changed**. Instead write a *confirmation entry*:
"Checked X by doing Y, saw Z, therefore it is correct. No change." This is as valuable as a fix. The owner explicitly
wants every area *visited and confirmed*, not only the broken ones.

### 1.4 Hard prohibitions

* Do not run destructive commands on any real database (the developer database is called `dvs`). Tests use databases whose
  name ends in `test`; the test setup refuses anything else. Never weaken that guard.
* Do not print secrets (`.env` contents, passwords, signing keys, tokens). Say "set / not set".
* Do not push to `main`. Work on the feature branch; the owner merges after green CI.
* Do not remove a capability to make a problem go away. Fix the problem.
* Do not add dependencies casually. Each new dependency needs a reason, a licence check, a version pin and consent.
* Do not rename public routes, database columns or API fields without a migration and a compatibility plan.
* Do not "improve" visual style that the owner likes. **The look is approved** (professional, blue/slate, card-based).
  The weakness is *how things work*, not how they look. Visual changes are limited to consistency, clarity, spacing,
  accessibility and the problems listed here.

### 1.5 Owner decisions already made (do not reopen without a strong reason)

* The saved-batch flow is **not** the default until a registrar completes a 20-file batch unaided; "Match" stays the default
  and is labelled "not saved".
* **Billing is monthly only for now.** Plans: Starter 15,000 RWF/month, 150 documents; Growth 30,000, 350; Institutional
  60,000, 700. Documents-per-month is a **hard cap** (no overage). Starter must never be below Free. Free trial ends at
  **90 days or 150 documents, whichever comes first**.
  * For the prices, i have only the ones of a month, nothing of annual is there , I do not need them so write well (all billing, subscriptions, database fields, and UI are strictly monthly only).
* Backups assume an **S3-compatible bucket with object lock**.
* Super-admin MFA is enforced **only after** recovery codes and a break-glass document exist.
* Splitting the very large `admin.py` is **deferred**; do not do it inside another batch.
* Commits are written in simple plain English, grouped by purpose, in the owner's git identity, no AI trailer unless the
  owner's instructions in the session say otherwise.

---

## 2. Project primer

### 2.1 What DDVS is

Digital Document Verification System. Institutions (universities, TVET schools, training centres, professional bodies) issue
credentials. Each credential PDF is **stamped with a QR code** and a unique ID, **cryptographically signed**, and recorded.
Anyone (employer, agency, holder) can verify a credential by scanning the QR, typing the ID, or uploading the file and gets
VALID / TAMPERED / REVOKED / NOT FOUND, with the holder's identity **masked** publicly. Holders log in with an emailed code
and see their own documents.

### 2.2 Stack

* **Backend:** FastAPI, SQLAlchemy, Alembic (about 40+ migrations, apply cleanly from empty), PostgreSQL, Redis (rate limits,
  optional), Pillow, reportlab, pypdf. Python 3.12.
* **Frontend:** Next.js 16 (App Router, Turbopack in dev), React 19, Tailwind 3.4, vitest, Playwright.
* **Storage:** local disk in development; S3-compatible (MinIO) in production.
* **Repo layout (under `dvs-project/`):** `dvs-backend/`, `dvs-frontend/`, `infra/` (nginx, backup scripts), `docs/`,
  `scripts/` (Windows dev launchers), `.github/workflows/ci.yml`.
* **Local Host Environment:** Windows (PowerShell/CMD). Backend venv is located at `dvs-backend/venv/Scripts/python.exe`. When running pytest locally on Windows, supply `--basetemp=pytest-temp` to avoid Windows temporary folder permission conflicts.
* **Prototype:** `prototype/` is a clickable Vite prototype that covers all fourteen capabilities and shows **the way the
  owner wants the finished system to look and behave**. It is a *reference for screens and behaviour*, not production code
  (it has no server). Section 15 lists exactly what to port from it. Run it with `cd prototype && npm install && npm run dev`.

### 2.3 Roles

`super_admin` (platform), `institution_admin`, `registrar` (creates; admin approves), `auditor` (read-only), and the **holder**
(student; email one-time code; not a staff role). Tenant isolation is by `institution_id`. The route-authorization matrix and
cross-tenant tests exist; extend them, never bypass them.

### 2.4 Security design already in place (confirm, do not rebuild)

* Per-institution **Ed25519** signing keys; signed credential snapshot (v2); document SHA-256.
* Audit log with an **HMAC hash chain** (tail truncation is not detectable without an external anchor: see batch 4).
* Argon2id passwords; JWT with a single locked algorithm; HttpOnly cookies; CSRF token; CSP with nonce; `Permissions-Policy`
  allows the camera for our own pages only.
* Pooled **PDF sandbox workers** (10-second parse timeout) for uploaded PDFs.
* Image intake (JPEG/PNG by magic bytes, 50 MP cap, EXIF transpose) converts to A4 PDF.
* A permanent test (`tests/test_no_open_routes.py`) proves every API route refuses a visitor who is not logged in except a
  short, explicit public list.

### 2.5 Verified facts from the last working sessions (re-verify before relying on them)

* CI is self-contained and green: ruff, alembic check, 758 backend unit tests, 128 integration tests against real PostgreSQL,
  frontend lint/typecheck/vitest/build, one Playwright spec, docker build. Lint rules live in `dvs-backend/ruff.toml`.
  * Warning for test analysis: tests/conftest.py uses MagicMock for the database fixture under certain configurations. Do not mistake mocked fixture behavior or collection warnings for broken production database logic.
* Institution registration is now a 3-step wizard with type, accreditation body, website, document upload, confirm password,
  10-character passwords. End-to-end run (apply → super admin sees evidence → four-point checklist → approve → first login →
  terms → overview) **worked** in a browser.
* Bulk issuing (the "Match certificates" panel) is a five-step flow like the prototype, **Upload → Match people → Add QR codes →
  Preview → Download**: drop or choose PDFs or one ZIP → automatic matching → the person decides anything uncertain (choose a
  person, leave out, put back, **same for many**, leave out all unmatched, assign unnamed files in order) → one QR place for the
  whole batch (four corners **or placed by hand**) with a **SIMULATION** preview → a preview of every document → "Generate" →
  unique IDs → tick which documents to download as a **ZIP** or **one PDF to print**, with a visible warning if any was left out.
  Details and file locations are in section 16.
* Billing: paid plans always expire and are always capped even when the global "charges" switch is off; a batch that would cross
  the limit is refused up front; the super admin can edit plans and change an institution's plan; plan card text is derived
  from the real limit.
* The login page hides Google sign-in unless it is configured.

### 2.6 Known open weaknesses (the starting backlog; each needs consent before action)

These are real findings. Each is addressed in the batch named in brackets.

1. Holder/notification emails (application received, rejected, issued notice) are sent on a **background thread with no retry**;
   a failed send is lost. Use the durable outbox with retries. [B9]
2. Nothing makes a **pending application expire or nudges** the super admin or the applicant. [B2, B3]
3. Approval email/notice content and the applicant's **plan choice** at first login were not reviewed; the terms page starts
   everyone on Starter by default. [B2, B8]
4. New institution **Overview shows no trial status** (days left, documents left) and the floating help button covers a card. [B6]
5. **Announcements have no audience** (all vs institutions vs one institution), no scheduling, no read tracking. They only have
   title, body, expiry, withdrawn. [B3]
6. **Two billing ledgers** (institution row vs subscription row) must agree; a repair step exists at read time. [B8]
7. Bulk student CSV import still uses the *old* required-field rules (only student number and name). [B5]
8. One invalid stored email (for example `@example.test`) can make a list endpoint return 500 because responses re-validate
   emails. [B4]
9. About a dozen `date.today()` calls ignore time zones; blind `except Exception` blocks exist (about 50); lazy imports
   inside functions exist to dodge circular imports. [B11]
10. Student **"Is this you?" claim step**, shorter/revocable holder sessions, French and Kinyarwanda are not done. [B7]
11. **Docker/production deployment has never been run**; encryption, off-site upload and `mc` backup steps are untested; no load
    test exists. [B9, B10]
12. Super-admin **MFA recovery codes and break-glass document** do not exist yet. [B4]
13. The ZIP/PDF download is built **in memory** (guarded by 200 documents / 300 MB). [B5, B10]
14. Public application document upload is unauthenticated by design (long random application id, one file, pending only,
    rate-limited): confirm abuse resistance under load. [B4]
15. Billing: Stripe never tested on a real account; payments rely on manual confirmation by a person. [B8]

---

## 3. Global rules (apply in every batch)

Treat these as acceptance criteria. A batch is not done until every rule that touches it is satisfied or an exception is
approved.

### G1. Validation: every input, everywhere

Validate **on the client for kindness and on the server for truth**. Never trust the client.

| Kind of field | Rule | Reject |
|---|---|---|
| Person name | letters (any language), spaces, hyphen, apostrophe, dot; 2–200 chars; trim; collapse inner spaces | digits, symbols like `<>{}$;`, control characters |
| Institution name | letters, digits, spaces, `& . , - ' ( )`; 3–200 | markup, only-symbols |
| Institution code | `A–Z0–9` only, 2–10, uppercase | everything else |
| Email | RFC-valid, lower-cased, max 200; production rejects reserved/special-use domains | `.test`, `.invalid`, spaces |
| Phone | optional leading `+`, then digits, spaces, `-`, `()`; 8–15 digits after stripping; normalise to `+250…` when local format | letters, symbols |
| Student/registration/ID numbers | letters, digits, `- / .` ; 1–80; no spaces at ends | markup, control characters |
| Year | 4-digit integer within a stated range | text |
| Money | integer RWF > 0, upper bound | decimals, negatives |
| URL (website) | `http://` or `https://` only, max 255 | `javascript:`, `data:` |
| Free text (notes, reasons) | length-limited, control characters stripped, **output always escaped** | raw HTML |
| Search/filter text | length-limited; `%` and `_` treated literally | wildcard injection |
| File upload | size cap + **content sniffing (magic bytes)**, not file name or declared type; allow-list; scan for parse bombs | everything else |
| Dates | real calendar dates; not in the impossible past/future | free text |

Every field must show: label, required marker, hint (when non-obvious), inline error in plain words, and must **block
impossible characters while typing where it helps** (for example a phone field should not accept letters) without being
annoying. Provide one shared validation module per side so rules are defined once.

### G2. Optional vs required

Required means "the system cannot do its job without it or cannot trust the record without it". Everything else is optional.
For each form, write the table *field → required? → why → validation → what depends on it* and have the owner approve it.

### G3. Security

* Parameterised queries only (SQLAlchemy). Search code for string-built SQL, `text(` with interpolation, `.like(` / `.ilike(`
  with user text (must escape `%`, `_`, `\`), `order_by` on user-supplied column names, dynamic table names. Prove with a test
  that sends `' OR 1=1 --`, `%`, `_`, very long strings and unicode tricks to every list/search endpoint.
* Authorization on **every** route and **every object**: role check *and* tenant check. Test with two institutions. The
  cross-tenant matrix must list every ID-bearing route.
* Output encoding everywhere; CSP stays strict; no `dangerouslySetInnerHTML` with user data.
* Rate limits on login, OTP, registration, public verification, uploads; lockout with safe messages (no account enumeration).
* Secrets only in environment; production start-up refuses weak/default secrets (already true: keep it).
* Uploaded files are never executed, never served inline with a guessed type; always `nosniff`, a restrictive CSP, and
  `Content-Disposition`.
* Audit every sensitive action (who, what, when, from where) and never log secrets or full personal data.

### G4. Speed (explicit budgets, measure them)

| Action | Budget (95th percentile, normal data) |
|---|---|
| Public verification by ID | < 300 ms server time, page usable < 1.5 s on 3G |
| Dashboard/overview | < 1 s server time |
| List pages (any table) | < 500 ms server time with pagination; never load everything |
| Upload + analysis of a 100-file batch | progress visible within 1 s; total < 60 s on a normal laptop |
| Generate/register 100 documents | < 90 s, with a progress bar and the ability to leave and return |
| Combined print PDF of 100 documents | < 60 s |

Rules: cursor or keyset pagination on big tables; indexes proven with `EXPLAIN`; no N+1 queries (count queries per request in
tests); heavy work (stamping, PDF merge, ZIP) off the request thread with progress; caching only with explicit invalidation
(for example the admin stats cache); `Cache-Control` correct for each route; images and fonts optimised; no layout shift;
no blocking third-party scripts.

### G5. Reliability

* Every external dependency (database, Redis, storage, email, Stripe) has a **timeout, a retry policy and a defined failure
  behaviour** that the user can understand. Write the failure table (section B9) and test each row.
* Money, quotas and issuance are **transactional and idempotent**: pressing a button twice, or a retry after a timeout, must
  not issue twice or charge twice.
* Anything that must not be lost goes through a **durable outbox** (emails, webhooks, audit anchors), not a fire-and-forget
  thread.
* Long jobs are resumable; half-finished work is never presented as complete.
* Health endpoints: liveness (cheap) and readiness (database, storage). Alert on them.

### G6. Privacy

Even when many documents are processed at once, **each holder's data is visible only to the institution that issued the
document, to the holder, and (masked) to verifiers.** In bulk screens, staff see only their own institution's people. Public
verification masks the name (for example "Jean P. H."). Combined print PDFs and ZIPs are generated on demand, never
stored publicly, `no-store`, and only for the signed-in institution. Exports contain only what the role may see. Personal data
retention and deletion rules must be written (soft delete exists; define hard-delete/anonymise policy).

### G7. Design consistency

Keep the approved look. Enforce a small design system: one set of spacing, type scale, colours, button variants, table,
form field, modal, toast, empty state, loading skeleton, error state and page header. Audit every page against it and list
deviations. Every page must have: a clear title, a one-line purpose, loading/empty/error states, a **back path** (a "Back to…"
link exists globally; verify it makes sense on each page), keyboard access, visible focus, and a mobile layout without
horizontal page scroll.

* **UI best practices checklist for every page (Phone, PC, and Tablet):**
  * **Phone (Mobile):** Phone and PC must be done exceptionally well. Every page must be rigorously verified on mobile screens (375px–430px). Zero horizontal scrolling, zero clipped cards, and zero overflow. Touch targets must be comfortable (minimum 44×44px with clear tap spacing). Forms, drawers, and modal sheets must stay fully visible when the mobile keyboard pops up. Navigation menus must collapse neatly into accessible mobile bars and must never cover underlying content or buttons.
  * **PC (Desktop):** A polished, executive desktop experience. Layouts must stay balanced with intentional container widths (never stretch single form fields or cards infinitely across 1920px displays). Complex tables must offer clear column alignments, readable typography, and smooth table scrolling without breaking page margins.
  * **Tablet:** Clean fluid adaptation between desktop sidebars and mobile sheets. Multi-step wizards and summary grids must reflow without awkward text wrapping or misaligned action buttons.
  * **Visual consistency and professional aesthetic:** The entire application must look cohesive, nice, and professional—arranged and designed with high standards. Enforce the approved blue/slate theme with crisp contrast, clean borders, subtle shadows, and intentional whitespace (4/8/16/24px spacing scale). Page elements must stay aligned to a consistent grid. Provide smooth state transitions (loading skeletons that match content shape instead of jarring blank shifts, clear inline field errors, and distinct confirmation toasts). Floating widgets or help buttons must be anchored in reserved layout slots and never overlap cards or text.

### G8. Accessibility and language

WCAG 2.2 AA: contrast, labels, focus order, `aria-live` for status, no colour-only meaning, text resize to 200 %. Plain English
messages that say **what happened and what to do next**. Prepare for **English, French and Kinyarwanda** (extract all strings;
do not translate without consent).

### G9. Code quality

Small functions, clear names, no dead code, no copy-paste (shared helpers for repeated logic: the three duplicated download
buttons were already merged into one component, keep that spirit), type hints/TypeScript strict, comments explain *why*,
ruff rules in `ruff.toml` must pass in CI, no blanket `except Exception` without logging and a reason, time zones explicit
(UTC in storage). New code carries tests. `admin.py` is large: **do not split it now**, but do not make it bigger without need.

### G10. Tests

Unit (fast, no network), integration (real PostgreSQL), end-to-end (browser). Add a regression test for every bug fixed.
Keep the "no open routes" test and the cross-tenant matrix current. Tests must be deterministic; no sleeping for timing.
CI must stay green and self-contained.

### G11. Documentation

Every batch ends by updating the relevant document (this file's backlog, `KNOWN_ISSUES.md`, user guides). Remove or correct stale
statements in `docs/`. Keep a single source of truth for environment variables and for the endpoint inventory.

---

## 4. Batch plan (do them in this order; report after each)

| Batch | Name | Purpose |
|---|---|---|
| B0 | Baseline and inventory | Know the real current state before judging |
| B1 | Public pages | First impression, trust, clarity |
| B2 | Institution registration | A complete, validated, closed module |
| B3 | Super admin portal | Every tab judged; wiring; announcements; reports |
| B4 | Platform security and integrity | Injection, uploads, camera/QR, signing, audit, MFA |
| B5 | The core flow: issuing documents | Bulk (CSV/ZIP/PDF), single, assign-to-existing; the easiest process in the system |
| B6 | Institution portal, tab by tab | Purpose, content, wiring, keep/merge/remove |
| B7 | Holder and verifier experience | Wallet, claim, verify, camera |
| B8 | Billing and plans | Lifecycle, caps, payments, notices |
| B9 | Reliability, backup, disaster recovery, deployment | Real production operation |
| B10 | Performance and load | Measured, not assumed |
| B11 | Code quality, tests, documentation | Make it maintainable |
| B12 | Challenges: what the owner may have forgotten | Proposals, each needing consent |
| B13 | Port the prototype's behaviour | Bring the screens and flows in section 15 into the real system, area by area |

For every batch use the **Batch template (section 12)**.

---

## B0. Baseline and inventory

**Goal:** know the truth before opinions.

Do and report:

1. Run all test suites and the linters. Record counts. Run `alembic upgrade head` on an empty scratch database and `alembic check`.
2. Start the app locally (the repo has `run-dev.bat` and `scripts/`). Open it in a browser. Note startup time and any console errors.
3. Generate the **route inventory** from `app.routes` and compare with `docs/ENDPOINT-INVENTORY.md`. List differences.
4. Generate the **table inventory** from the database: tables, row counts, indexes, foreign keys. Flag missing indexes on foreign keys and filter columns.
5. List environment variables in `config.py` vs `.env.production.example`. Flag any that production must set.
6. Walk every page the frontend defines (list files under `app/`). Produce a **site map**: public, auth, institution, admin, holder.
7. Check the running servers do not hide errors (look at the logs for warnings during a normal click-through).

**Output:** a one-page "state of the system" with evidence tags, and the confirmed list of what is already good.

**Ask the owner:** which environments exist (development only? staging? production?), who the first real institutions are, and the expected size (institutions, holders, documents per year) so budgets in G4 can be tuned.

---

## B1. Public pages

**Pages:** home, verify (ID / upload / scan), verify result, institutions directory, trust/how it works, login (institution), admin login, student portal login, register institution, terms, privacy, 404/error pages.

**For each page judge and write down:**

* Purpose in one sentence; is it obvious within 5 seconds to a first-time visitor (employer, holder, institution)?
* Content: is every claim true and provable? (Do not claim "blockchain" if it is a hash chain; do not claim "national platform" unless true.) Is there a clear statement of **why this is more trustworthy than a plain QR link** (signature, tamper detection, per-institution keys, audit chain)? The older notes flagged this as missing.
* Calls to action: one primary action per page.
* Trust signals: who runs it, contact, privacy, terms, status page, how to report a fake.
* Verification page quality: three methods (type ID, upload file, scan QR) are equally easy; the scan works on a phone in sunlight; the page explains each result (VALID, TAMPERED, REVOKED, EXPIRED, NOT FOUND) in plain words and what the verifier should do next.
* Result page: shows institution name and logo, document type, issue date, status, **masked holder**, verification time, a "verify again" and a "report a problem" path; never leaks private data.
* Performance: the verification page must load fast on slow mobile networks (small payload, no heavy images, cached shell). Public stats must be cheap.
* SEO and sharing (public pages only): titles, descriptions, canonical URLs. Verification result URLs must **not** be indexed.
* Legal: terms and privacy exist and match behaviour.
* Accessibility and language switch placeholder.

**Questions for the owner (include them in your report; recommended answers in italics):**

* Should the home page show live public statistics (documents verified)? *Yes, but cached 5 minutes and rounded; never reveal institution-level volumes.*
* Should there be an offline/SMS verification path for areas with poor internet (an old idea flagged as valuable for Rwanda)? *Propose as a later, separate batch: SMS code returns a masked result; needs a gateway and cost model.*
* Should a visitor see the institutions directory? *Yes, approved institutions only, with name, type, logo, website; no emails or phone numbers.*

---

## B2. Institution registration (make it a closed, complete module)

**Facts (re-verify):** a 3-step wizard exists (Institution → Contact and applicant → Account and review). Fields: name, code,
type (University, TVET institution, Training centre, Professional body, Secondary school, Other), registration number,
accreditation body, official email, phone, website (optional), address, applicant name, role (optional), password + confirm,
accreditation document (recommended, one PDF/PNG/JPEG ≤ 5 MB), terms checkbox. Server requires all of these except website,
role and document. Duplicate name/code/email is refused. Status is `pending` until the super admin ticks a four-point checklist
and approves. After approval the applicant logs in, accepts the terms, and the trial starts.

**Judge, field by field (build the table and get approval):**

| Field | Required? | Validation (see G1) | Why we need it | Who sees it |
|---|---|---|---|---|

Specifically check and report:

1. **Is every required field truly required, and is every optional field truly optional?** Challenge each one. Consider adding: contact person's **own** email separate from the institution's official email; a **second contact**; a **tax/registration document number**; the **intended number of documents per year** (helps plan choice and abuse detection); **country/district** as a controlled list; **logo** (optional; can also be added later in Settings).
2. **Input validation per field** exactly as G1. A phone field must refuse letters. The code field must refuse symbols. The name must refuse markup. The website must be http/https. Test each with hostile input. Server and client rules must be the same module/spec.
3. **Email ownership:** should the applicant **verify the email** (a link or code) before the application reaches the super admin? *Recommended: yes. It removes typos, fake addresses and spam, and proves the applicant controls the official mailbox. Send a code; mark the application `email_verified` before it enters the pending queue.* Propose it.
4. **Anti-abuse:** rate limit per IP and per email (exists: 5 per hour per IP); add CAPTCHA only if abuse appears; honeypot field; reject disposable-email domains; reject names that are only symbols.
5. **Layout and usability:** does the form need scrolling at 1366×768 and on a phone? A wizard step should fit one screen at common laptop sizes; if not, tighten spacing or move fields. Is the progress indicator clear? Do Back/Continue keep entered values? Does Enter move forward? Does the error message say exactly which field and why? Is focus moved to the first error?
6. **Password:** 10+ characters; show/hide; strength meter; explain rules *before* typing; block the most common passwords and passwords containing the institution name/email; no composition rules that backfire (prefer length + blocklist). Confirm password must match.
7. **Review step and terms:** the review lists everything; the terms checkbox links to the actual terms and privacy documents (open in a new tab, do not lose form state).
8. **Submission outcome:** a clear confirmation page: what happens next, how long review takes (state a service target, for example 2 working days), where to ask, and **an application reference number** the applicant can quote. Also email a copy. Provide a **status check** page ("Check my application") using reference + email so applicants need not email support.
9. **Document upload:** content-sniffed, size-limited, stored privately, shown only to the super admin; failure after submission must not lose the application (it does not; the page says so). Offer "send the document later" with a secure link in the confirmation email.
10. **Closing the module (definition of done):** a pending application must always end in one of: *approved*, *rejected (with reason, emailed)*, *needs more information (emailed, applicant can respond, status page shows what is asked)*, or *expired* (no response after N days, emailed, data retained per policy). Specify N (recommend 14 days for needs-info, 30 days for untouched pending, with reminders to the super admin at 3 and 7 days). After approval: welcome email with the login link and first steps; first login: terms → (optional plan choice) → onboarding checklist. After rejection: reapply path that pre-fills the form.
11. **Wiring check:** application → `institutions` row (status pending) → admin pending list → detail page → checklist → approval creates the admin user, signing keypair, trial dates; audit entries exist for each step; emails go through the **outbox** with retry. Confirm each hop with a database query, not a guess.
12. **Notifications:** super admin should be told (in-app badge and optionally email) when a new application arrives, and the pending count must be correct and cached safely.

**Report the module as closed only when** all of the above pass and an end-to-end browser test (apply → verify email → admin approves → first login → terms → overview) is part of the automated suite.

---

## B3. Super admin portal

**Facts (re-verify):** the admin console has a sidebar with groups — *Workspace* (Overview); *Institutions* (Pending
applications, Approved, Suspended, Archived); *Operations* (Global documents, Disputes, Payments and trials); *Platform*
(All users, Create user, Messages, Announcements, Audit logs, Security and MFA). Admin login is at a separate URL.
`/admin` redirects to the admin login when not signed in. The admin can approve (four-point checklist), reject, request
information, suspend, archive, edit plans and prices, change an institution's plan, confirm or reject payment claims, pause or
extend trials, publish announcements, and see audit logs.

**Judge each tab. For every tab write the five-line card:**

```
Tab:            <name>
Who needs it and when?      <one sentence>
What must be on it?         <data, filters, actions, empty state>
How is it wired?            <API route → service → table(s) → what changes elsewhere>
Verdict:                    KEEP AS IS (with evidence) | IMPROVE (proposal) | MERGE with X | REMOVE (reason)
```

Questions to answer about the portal as a whole:

1. **How many tabs? Are all needed?** Count them. Challenge duplicates: "Pending / Approved / Suspended / Archived" could be one
   **Institutions** page with status filter chips and counts (fewer clicks, one search); "Create user" could live inside "All
   users" as an action; "Messages" and "Disputes" may share an inbox. Do **not** change just to change: show the benefit first.
2. **Is the order right?** The most frequent daily tasks (pending applications, payment claims, messages) should be one click
   from the overview and show counters (badges) that are accurate in real time.
3. **Overview (dashboard):** does it answer "what needs my attention today?" first (pending applications, payment claims
   awaiting, disputes open, system health, failed emails, expiring subscriptions), and "how is the platform doing?" second
   (institutions by status, documents issued per day, verifications per day, tamper alerts, revenue/claims)? Add a trend line
   and a clear "needs attention" list with direct links. Every number must link to the list that explains it.
4. **URL and access security:** the admin area must be unreachable without a super-admin session (verify by requesting every
   `/admin/**` URL while signed out and while signed in as an institution admin: expect redirect/403, never content). Backend
   admin routes require the super-admin role (the open-route test covers signed-out; add a test for *wrong role*). Consider an
   obscure admin login path plus IP allow-listing in production, short admin sessions, re-authentication for dangerous actions
   (suspend, plan change, key rotation, user deletion), and MFA (after recovery codes exist).
5. **Is he able to reach everything reasonably expected?** List the needs: view any institution's profile, users, documents
   (read-only "support view" with a mandatory reason, audited), billing state, usage, signing-key status; reset an institution
   user's access; suspend and reinstate; export lists; see platform-wide audit; see health. Mark what is missing.
6. **Immediate effect ("when he changes something, is it really impactful everywhere, at once?")** Build a **change-propagation
   table** and test each row live (two browser sessions, one admin, one institution):

   | Admin action | What must change | Where it must show | Test |
   |---|---|---|---|
   | Approve application | status, user, keys, trial | institution can log in; pending count drops; audit entry | e2e |
   | Reject application | status, reason | applicant status page; email | e2e |
   | Suspend institution | status | institution's open sessions fail on next call; verification of its documents still works but shows a notice | e2e |
   | Edit plan price/limit | plan row | institution billing page and caps on next request | exists (unit) |
   | Change institution plan | subscription and institution row | billing banner, caps, templates feature | e2e |
   | Confirm payment | subscription period, billing record | banner, caps, reminders scheduled | e2e |
   | Pause/extend trial | trial dates/flag | issuing blocked/allowed | e2e |
   | Publish/withdraw announcement | announcement row | institution dashboards (poll or push) | e2e |
   | Revoke a document | status | public verification shows REVOKED within seconds (cache invalidated) | e2e |
   | Deactivate a user | `is_active` and sessions | next request denied | e2e |

   Any row that relies on a cache must state its **maximum staleness** and the invalidation trigger.
7. **Announcements (the owner asked for this explicitly).** Today an announcement has only title, body, expiry and withdrawn
   state, and is global. Design and propose:
   * **Audience:** all institutions / selected institutions / by status (trial, paid, expiring) / by plan / all staff roles /
     holders (holder portal banner). Preview "who will see this" with a count before publishing.
   * **Channels:** in-app banner (dismissible, persists until expiry), email (through the outbox, rate-limited, unsubscribe
     for non-critical), and for critical notices a modal on next login that must be acknowledged.
   * **Severity:** info / warning / critical (colours and behaviour differ). Critical cannot be dismissed without acknowledgement.
   * **Schedule and duration:** start time, end time (default 7 days), recurring maintenance windows; auto-withdraw at expiry.
   * **Tracking:** delivered, seen, acknowledged counts; ability to **resend** to those who have not seen it; withdraw instantly.
   * **Where it reaches and for how long** must be stated on the publish screen in plain words ("Will appear for 42 institutions
     from now until 20 Oct 2026, 17:00").
   * Audit every publish/withdraw. Rate-limit so one admin cannot spam.
8. **Reports for the super admin:** which reports exist? Propose and check: applications funnel (submitted → verified email →
   reviewed → approved) with median time to decision; institutions by status/type/plan; documents issued per institution and
   per month; verifications per day and result mix; tamper/revoked rates; revenue and payment-claim ageing; trial-to-paid
   conversion; support response time; failed-email count; storage usage. Each report: date range, filters, CSV export (formula
   injection safe: prefix `= + - @`), cached with a visible "as of" time, and fast.
9. **Search and tables:** every list has search, filters, sort, pagination (server side), a stable URL (state in the query
   string so a link can be shared), bulk selection where useful, and a CSV export.
10. **Data structure enforcement and simplicity:** are statuses enums with a defined state machine (pending → approved →
    suspended → archived, with allowed transitions enforced in one function and tested)? Are there two sources of truth
    (institution row and subscription row)? Propose consolidating reads behind one function and adding a database
    constraint or periodic reconciliation check. Are timestamps UTC? Are foreign keys and unique constraints in place?
11. **Consistency and code quality of the admin UI:** same table, same filters, same modals, same toasts, same confirm
    dialogs. List the deviations and propose fixes.
12. **Audit logs page:** filters (actor, action, target, date, institution), export, integrity check button that runs the chain
    verification and shows the result with the external anchor (see B4).

**Do not** rebuild the portal. Confirm what is good, propose the smallest changes that give the most benefit, and wait for consent.

---

## B4. Platform security and integrity

Work through and report each as KEEP / IMPROVE:

1. **SQL injection and query safety** (G3). Produce the search results of your code audit and the tests you added.
2. **Authentication:** login throttling, lockout, password reset flow (token single-use, short expiry, no user enumeration),
   session lifetime (access 30 min, refresh 7 days, rotation), device fingerprint, logout everywhere, **"keep me signed in"**
   choice (recommended: unticked means the session ends when the browser closes; super admin: 1 hour idle timeout), CSRF.
3. **MFA:** TOTP exists. Add **recovery codes** and a written **break-glass procedure** (documented, tested), *then* require MFA
   for super admin, and offer it to institution admins.
4. **Authorization:** the matrix tests; add wrong-role tests for admin routes; add object-level tests for every new route.
5. **File uploads (documents, logos, accreditation, CSV, ZIP):** size caps, magic-byte sniffing, ZIP bomb protection (ratio and
   total-size limits exist; verify), path traversal in file names (ZIP entries and download names), PDF sandbox with timeout,
   image decompression bombs (pixel cap exists), antivirus scanning hook (ClamAV optional; propose), filename sanitisation,
   storage keys never derived from user text, private storage only.
6. **Camera and QR scanning:** the camera policy allows our own pages only. Verify: permission prompts explain why; fallback to
   typing the ID; the scanner only accepts our URL pattern or ID format and never navigates to an arbitrary URL; works in low
   light (torch toggle if supported); works on iOS Safari and Android Chrome; scanning does not send the image anywhere (it is
   decoded locally). Test with damaged QR codes.
7. **Document verification logic:** confirm each result path with tests: valid; edited PDF (hash mismatch → TAMPERED); forged
   database record (signature mismatch → TAMPERED); revoked; reissued (shows superseded and links to the new one); expired;
   institution suspended; wrong ID; very long ID; ID with injection characters. Confirm the public response never includes
   private data, and that timing does not reveal whether an ID exists (best effort).
8. **Signing keys:** per-institution Ed25519; private keys encrypted at rest (KMS/password); rotation and revocation states;
   a **read-only "signing key" page** for the institution showing status and public key fingerprint (not yet built);
   documented procedure if a key is suspected compromised (revoke, re-sign, notify).
9. **Audit chain:** tail truncation is undetectable without an external anchor. Implement **periodic anchoring** of the latest
   chain head to an immutable store (object-lock bucket or a separate write-once table) and a verifier that compares. Run it
   daily and alert on mismatch. The backup script already records the head; reuse it.
10. **Transport and headers:** TLS, HSTS, secure cookies in production, `SameSite`, CSP (nonce), `frame-ancestors none`
    (note: blob frames must stay allowed for certificate previews, covered by a test), `nosniff`, referrer policy.
11. **Responses must not break on one bad record:** an invalid stored email must never turn a whole list into a 500 (response
    models should not re-validate stored data as strict email). Add a test with deliberately odd stored values.
12. **Dependency and supply chain:** audit Python and Node dependencies; pin versions; schedule updates; CI step that fails on
    known high vulnerabilities.
13. **Privacy and compliance:** data inventory, retention, subject-access/erasure process, consent for holder emails, a
    breach-response checklist. (Rwanda's data-protection law applies; write down how the system meets it.)

---

## B5. The core flow: issuing documents (the easiest, clearest process in the whole system)

> **The owner's emphasis, in their own words:** uploading documents and possibly a CSV of people must be the *very easiest
> and most understandable* process in the system: matching, preview, bulk upload, bulk preview, bulk placement of the QR
> position, **one button to generate all documents**. Even when many documents are processed at once, **every document and its
> holder must keep privacy**. One-by-one must exist as a second option. **Uploading a document and assigning it to an
> existing person must also exist.** Think hard, look at how other verification systems do it, and make it the best.

### 5.0 Design principles

1. **One screen, one question.** Never show the user more than one decision at a time; show progress ("Step 2 of 4").
2. **Safe by default, quick when sure.** Automatic where certain; a person confirms where not; nothing unclear is issued silently.
3. **Never lose work.** Refresh or leave and return: the batch is still there (saved draft) with its state.
4. **Plain words.** "3 need your help" not "unresolved items: 3".
5. **Always reversible until the final button.** Nothing is issued until "Generate". After that, corrections are explicit (revoke/reissue).
6. **Privacy by construction** (G6).
7. **Fast feedback.** Show progress per file; never a blank spinner.

### 5.1 The three ways in (choose at the top, one sentence each)

| Way | When to use | What the user provides |
|---|---|---|
| **A. Bulk with a people list (CSV)** | The institution has a list of graduates | A CSV of people + the certificates (ZIP or many PDFs) |
| **B. Bulk from certificates only** | Names are printed on the certificates | A ZIP/PDFs/images; the system reads the names and matches to the student register |
| **C. One document** | A single certificate | One file + choose the person (existing or new) |

Plus **"Assign to an existing person"**: from a person's page ("Issue a document to this student") the person is already chosen,
so the user only uploads the file and picks the type. Also available from the bulk screen's "choose a person" list.

### 5.2 The CSV (people list): make it obvious

Offer **"Download the template"** and **"Download an example filled in"** right where the upload is. Show a short, friendly
table of columns *before* upload:

| Column | Required? | Rule | Example |
|---|---|---|---|
| `full_name` | **Yes** | letters, spaces, `- ' .` | Jean Pierre Habimana |
| `email` | **Yes** | valid email (holder logs in with it) | jean@example.com |
| `program` | **Yes** | text, 2–200 | BSc Computer Science |
| `level` | **Yes** | one of the institution's levels (Certificate, Diploma, Degree, …) | Degree |
| `student_number` | No | blank = **automatic** (`CODE-00001`) | 22001234 |
| `document_type` | No | code from the list; default per level | DEG |
| `issue_year` | No | 4 digits | 2026 |
| `grade_class` | No | text | First Class |
| `pdf_filename` | No | exact name of the certificate file to attach | jean_degree.pdf |
| `department`, `phone`, `national_id`, `date_of_birth` | No | validated per G1 | |

Rules for the CSV step:

* Accept UTF-8 with or without BOM, comma or semicolon (detect), Excel-exported files; reject macros/other formats with a clear
  message. Max rows and size stated up front.
* **Validate the whole file before doing anything** and show a **preview table with a status per row** (green OK, amber
  "will be created", red problem with the reason). Offer "Download the problems as CSV". Let the user fix and re-upload, or
  fix single cells inline.
* **Duplicates:** by student number, then by email; say what will happen ("2 already exist and will be matched, 18 will be
  created").
* **Never create people silently from a certificate.** (The system already refuses to create a new person from a certificate.)
* Note on formula injection: when exporting, prefix cells that start with `= + - @`.
* The bulk **student** import must follow the **same required fields** as the single registration form (name, program, level,
  email; number optional). Today it does not. Fix it (consent first).

### 5.3 Upload and matching (how a certificate finds its person)

Accept ZIP, many PDFs, JPG/PNG (converted to A4 PDF). Matching tiers (already implemented; confirm and keep):

1. Student number found in the text → automatic.
2. Exact full name → automatic.
3. Same words in another order → needs confirmation.
4. Close spelling → "possible", needs confirmation.
5. The CSV row names this file (`pdf_filename`) → automatic.
6. Only the **file name** suggests a person → suggestion, needs confirmation. **A match that rests only on the file name is never
   automatic** (changed 2026-10-17: anyone can name a file after a student, and an empty PDF named after a student used to
   count as a certain match).
7. Scans or no readable text → decided by the user, using the file name as a hint.
8. **Blank PDF** (no text, image or drawing on any page) → set aside as "Blank PDF" and can never be issued or put back.
9. **Damaged or password-protected PDF** → named and set aside ("Can't be opened"); the rest of the batch continues.
10. **Identical files** (same SHA-256) → the first stays; copies are set aside under "Left out" (nothing is deleted) and the
    screen asks whether the surviving file is meant for several people.
11. **Same name, several students** → "Choose the student ID": never automatic, the person decides with the ID and email shown.

The review screen must show, for each certificate: a **large readable preview** (the preview must work: blob frames are
allowed by the CSP and a test guards it), what the system read, who it thinks it is and **why in one line**, and big buttons:
*Yes, this person* · *Choose someone else* · *Leave this file out*. "Choose someone else" lists **the whole register A–Z with
search** (built). Keyboard shortcuts for speed (Enter confirm, arrows next). Group the list: **Ready**, **Needs you**, **Left
out**, with counts, and a filter. A "confirm all the sure ones" action must exist but **never** include doubtful ones.

Edge cases to test and report: two people with the same name; one person with two certificates (different types allowed;
same type twice blocked with a message); a certificate for someone not on the register (explain: add them first, with a link
that returns to the batch); the same file uploaded twice (detected by hash); a damaged PDF; a password-protected PDF; a 30 MB
PDF; 500 files; names with accents (José, Béatrice); Kinyarwanda names; all-capitals names.

### 5.4 QR placement in bulk (one decision for the whole batch)

* **(Done 2026-10-17)** One **"Where should the QR stamp go?"** control: **four corners, or "Place it by hand"** (drag the stamp on
  a page-shaped pad, or nudge with the arrow keys). A hand-placed spot is stored as `custom:X,Y`, where X and Y run 0 to 1
  across the space the stamp can move in, so the same place lands in the same relative spot on a page of any size and always
  stays inside the print margin. Sizes (small/normal/large) are **not built** (the backend knows position only).
* One **"Where should the QR stamp go?"** control with four corners, large and obvious, remembered per institution.
* A **live simulation** on a real page from the batch (dashed red box labelled SIMULATION) so the user sees exactly where it
  will land; a "next sample" button flips through different pages (portrait, landscape, scan). The real stamp and the
  simulation share the same placement code (already true).
* Detect when the chosen corner would **cover text or a seal** (scan the page area for content) and warn per file with a
  suggested corner; allow a per-file override *only if needed* (progressive disclosure, not the default).
* Size and margin respect printing (0.5 cm). Stamp contents: QR, "DVS VERIFIED", the ID. Offer **a stamp size** (small,
  normal, large) later; keep default simple.

### 5.5 The final step: one button

A single summary: "**24 certificates will be issued to 24 people.** Stamp: bottom right. Notify holders by email: yes/no."
Show quota check ("You have 126 documents left this month; this uses 24."). A required confirmation sentence ("I confirm these
records are authorised for issuance"). One big button: **Generate all documents**. Then:

* Progress bar with counts, resumable, safe to leave.
* **Idempotent**: double click or retry must not duplicate.
* Result screen: success count, failure list with reasons and a **"retry the failed ones"** button, then
  **Download one PDF to print (sorted by name)**, **Download as separate files (ZIP)**, **Copy the list of IDs**, **Email holders**
  (queued with retry), **Go to documents**. Warn loudly if any file was left out of a download (built).
* If the batch would exceed the plan's monthly limit or the trial quota it is **refused before starting** with exact numbers
  (built).

### 5.6 One by one (second option) and "assign to existing person"

* Single issuance form: pick the person (search the register, or "add new person" inline using the same required fields),
  choose the type, upload the PDF/image, pick the QR corner (default from settings), preview with simulation, issue.
* From a student's page: "Issue a document" pre-fills the person.
* Registrar flow: registrars submit, admins approve (maker-checker); the approval screen shows the preview and the matching
  evidence; bulk approve with the same safety rules.

### 5.7 Speed and reliability for this flow

* Analysis in parallel with a bounded worker pool; do not parse the same file twice; cache extracted text per file hash.
* Stream uploads; never hold a 200 MB ZIP in memory twice. The download builder currently builds in memory (limits: 200
  documents / 300 MB): propose streaming ZIP and a server-side job for bigger sets.
* Stamping is CPU-bound: run in worker processes; track progress in the database so a restart resumes.
* Measure with a generated 500-document batch and publish the numbers (G4).
* Emails to holders go through the outbox, not threads.

### 5.8 Privacy in bulk

* The matching screens show only the institution's own register. Holder emails are shown to staff but never in URLs or logs.
* Combined PDFs and ZIPs: `no-store`, generated per request, access-checked per document, never written to public storage.
* The holder receives only their own document. Public verification masks the name.
* Batch records and uploaded originals have a retention period; define it and purge on schedule.

### 5.9 Learn from others (the AI should research and report, briefly)

Look at how credential and verification products handle bulk issuing, template/CSV mapping, preview, duplicate detection and
holder wallets (for example Open Badges platforms, Accredible, Credly, Blockcerts, Digitary/Parchment, university transcript
exchanges, and government e-document systems). Report in half a page: what they do better, what to adopt, what to ignore.

---

## B6. Institution portal, tab by tab

**Facts (re-verify):** the sidebar shows Overview, All Credentials, Register documents, Pending Approvals, Templates,
Students, Verifications, Reports, Audit Logs, Team Users, Settings and Logo, Plan and Billing, Change Password, More.
Roles see different subsets.

For **each tab** produce the five-line card from B3 plus a **wiring diagram in words**, and answer: *is it really needed;
what should it contain; how is it wired; how should it be wired; which tabs it must talk to; why.* Start below; expand with
your own findings.

* **Overview.** Answers "what should I do today?" first: onboarding checklist (until done), **trial status (days left, documents
  left)** or plan status (renewal date, documents used this month vs limit), pending approvals, recent documents,
  announcements. Quick actions: Register documents, Add student, Download template. Fix the floating help button covering cards
  (give it a reserved space or move it). Every counter links to its list. Load under 1 s (cache with invalidation).
* **All Credentials.** The institution's ledger. Search (name, ID, student number), filters (type, status, year, department,
  date), sort, pagination, per-row actions (view, download stamped PDF, copy verification link, revoke, reissue, history),
  bulk actions (download print PDF/ZIP, export CSV). Status chips: pending, active, revoked, expired, disputed. Detail page:
  metadata, holder (masked or full per role), timeline (issued, approved, verified N times, revoked), signature and hash
  status, QR preview, verification link.
* **Register documents.** The B5 flow. Single entry point with the three ways. No dead ends: every step has Back and Cancel and
  keeps the draft.
* **Pending Approvals.** For admins: the registrar's submissions with preview and evidence, approve/reject with reason, bulk
  approve. Counter badge. Notify the registrar of the decision.
* **Templates.** Generate documents from a template and a CSV (Growth and above). Check: field editor usability, preview,
  limits (rows, size), plan gating message that explains how to upgrade, and the same one-button flow as B5. Confirm whether this
  tab is needed for most institutions; if it is a power feature, consider placing it under Register documents as "Generate from
  a template" rather than a top-level tab (proposal, with reasons).
* **Students (the register).** The people. Required: name, program, level, email; number optional and automatic. List with
  search, filters (program, level, year), import CSV (same required fields), export, edit, deactivate, merge duplicates,
  a person page with their documents and a button "Issue a document". Show whether the person has logged into the holder
  portal. Duplicate detection by email and number.
* **Verifications.** Who verified which document and when (counts, results, tamper attempts); filters; export; alerts for
  repeated failed or suspicious verifications (many different IDs from one address). Privacy: no verifier personal data beyond
  what is needed (country/approx., timestamp, method).
* **Reports.** Issuance by period/type/department, verification volume and results, approvals turnaround, revoked/disputed,
  user activity; date range, filters, CSV/PDF export, "as of" time, fast. Confirm which reports institutions really need
  (ask 3 real registrars) and drop the rest.
* **Audit Logs.** Who did what: filters, export, no secrets, integrity statement. Read-only for auditors.
* **Team Users.** Add staff (email invite with a one-time link, not an emailed password), role assignment (admin, registrar,
  auditor), deactivate, reset access, last login, MFA status, delegation with expiry. Limits per plan are enforced with a clear
  message. Show a **permission matrix** (what each role can do) read-only on the page.
* **Settings and Logo.** What should be here: institution profile (name, code, type, website, address, phone; **code is
  read-only** because it prefixes IDs), logo (preview where it appears: verification result and stamped page), default QR
  corner, holder label ("Student", "Member", "Trainee"), what sections exist (students/courses/grades), public-PDF
  permission, notification preferences (email holders on issuance), **signing key status (read-only: created date, fingerprint,
  state)**, data export, and a clearly separated danger zone (request closure). Each setting says what it affects. Changes are
  audited and take effect immediately (test).
* **Plan and Billing.** Current plan, renewal/expiry date, usage bar (documents this month / limit), team users used / limit,
  trial status, upgrade options (monthly only, Starter/Growth/Institutional), how to pay (mobile money / bank, reference),
  claim status (pending/confirmed/rejected with reason), history, invoices/receipts (needs real company details; placeholders
  must not appear in production), what happens at the limit and at expiry (plain words), and reminders (14, 5, 2, 1 days).
* **Change Password.** Rules shown, strength, current password required, signs out other sessions, explains MFA.
* **More.** What is under it? Every item must justify itself; promote or remove.
* **Support.** The "talk to admin" widget: conversation history, status, response time promise, attachment (safe), email
  copy. Make sure it never covers content.

Global to the portal: consistent page header, breadcrumbs or the Back link, empty states that teach ("No students yet: add
your first, or import a CSV"), error states with retry, skeletons not spinners, and every list shareable by URL.

---

## B7. Holder and verifier experience

* **Holder login** (email code): code expiry short; resend with cooldown; rate limits; no enumeration; session length decided
  (propose 8 hours, revocable); "sign out everywhere".
* **"Is this you?" claim step** (not built): the first time a holder logs in, show the institution and name on file and ask
  to confirm; allow "this is not me" which flags the record for the institution. Define what happens when an email is shared or
  has changed (institution can update the email; holder re-verifies).
* **Holder portal:** list of documents with status, download the stamped PDF, share a **verification link or QR** (optionally
  time-limited and revocable), see **who verified** (count/time), request a correction/dispute with a form that goes to the
  institution, notification preferences. Printable "verification card".
* **Employer/verifier experience:** the three methods, clear result page, optional "verify many" for HR (upload a list of IDs,
  get a CSV of results; rate-limited, free tier).
* **Languages:** English/French/Kinyarwanda strings extracted; right-to-left not needed.
* **Accessibility on public screens** is mandatory.

---

## B8. Billing and plans

State the lifecycle as a diagram in words and prove each arrow with a test:

`application → approved → terms → trial (90 days or 150 documents, whichever first) → [claim a plan and if he chooses free, no problem, and if he chooses paid or institutional, then go to payments] → admin confirms or not confirm → if confirm, paid period starts that moment (30 days) → reminders at 14/5/2/1 days → renew (unused time is kept) or expire → issuing blocked → payment again`.

Check and report:

1. **One source of truth.** Today the institution row and the subscription row both hold billing facts and a repair step runs on
   read. Propose a single read function and a reconciliation job with an alert; later consider merging (schema change, needs
   consent).
2. **Caps:** documents per month hard cap (calendar month today). Decide whether the month should run **from the payment date**
   instead (recommended before charging, to avoid a full allowance for three days). Show usage clearly; warn at 80 % and 100 %.
3. **Batch pre-checks** (built): refuse a batch that cannot fit, with exact numbers.
4. **Admin tools:** edit plans (built), change an institution's plan, record payment, confirm/reject claims with reasons,
   extend/pause trial, view history. All audited; all effects immediate (B3 table).
5. **Payments:** manual mobile money/bank confirmation works but depends on a person; add an SLA, a queue view with age, and
   notifications to the super admin. Stripe: never tested on a real account; propose a sandbox test plan. Never store card data.
6. **Real company details** (company name, TIN, MoMo number, bank account) are placeholders and the invoice endpoint returns 503
   until set. Make the screen say "payment details will be given by support" until configured; never show placeholders.
7. **Taxes and receipts:** generate a receipt per confirmed payment (sequential numbers, company details, plan, period, amount).
   Ask the owner about VAT.
8. **Edge cases:** upgrade mid-period (currently starts a new period and drops unused days: propose crediting), downgrade
   (when allowed, what about extra users), payment reference reuse, refund process, suspended institution with a paid plan,
   currency rounding, clock/time-zone at month boundaries.
9. **Notifications** go through the outbox; each has a de-duplication key.

**Questions for the owner (with recommended answers):** Should unused monthly documents roll over? *No for monthly plans.*
Should there be a one-time top-up pack when the cap is reached? *Yes, manual at first.* Should annual billing return later?
*Yes, with a yearly pool and a monthly burst limit (about 3× the monthly number) so nobody spends a year's allowance in a day.*
* **Monthly-only clarification:** For the prices, i have only the ones of a month, nothing of annual is there , I do not need them so write well. Do not introduce annual billing or annual calculations.

---

## B9. Reliability, backup, disaster recovery, deployment

### 9.1 Failure table (complete and test every row)

| If this fails… | The user sees… | The system does… | Recovery |
|---|---|---|---|
| Database down | "Temporarily unavailable, try again" (no stack traces) | readiness fails, alerts fire, requests fail fast | restart/failover; restore from backup if corrupt |
| Storage (S3/disk) down | uploads and downloads fail clearly; verification of existing documents still answers (metadata) | retries with backoff; queue stamping jobs | restore storage; reconcile missing files |
| Redis down | rate limits fall back to in-memory per process (document the weaker protection) | log + alert | restart Redis |
| Email provider down | actions succeed; "email will be sent shortly" | **outbox retries** with backoff, dead-letter list, admin view of failures | fix provider; resend dead letters |
| PDF worker hangs | one file fails with a clear message | pool recreated; batch continues | none needed |
| Server restarts mid-batch | batch shows its true state and **resume** | jobs are idempotent | resume |
| Signing key unavailable | issuing blocked with a clear message; verification still works with stored public keys | alert | restore key from encrypted backup |
| Clock skew | tokens/OTPs misbehave | NTP monitoring | fix clock |
| Disk full | uploads refused cleanly | alert at 80 % | expand/cleanup |
| Bad deploy | rollback in minutes | migrations are backward-compatible for one release | roll back image; restore if needed |
| Ransomware/insider deletion | — | backups are **off-site, encrypted, object-locked**, audit head anchored externally | restore drill |

### 9.2 Backups

* What is backed up: PostgreSQL (logical dump verified by read-back, plus WAL archiving for point-in-time recovery),
  uploaded files (`mc mirror` or bucket versioning + object lock), **encryption keys and signing-key material** (separately,
  offline, split custody), configuration (not secrets in plain text).
* Schedule: database nightly full + continuous WAL; files continuous/versioned; retention 30 daily, 12 monthly, 3 yearly.
* **RPO** (data you can lose) target: 5 minutes. **RTO** (time to restore) target: 1 hour. State them, then prove them.
* **Restore drills** monthly into a scratch environment with the provided scripts; the drill compares the audit chain head to
  the anchor and checks row counts and a sample of document verifications. Record each drill result.
* Monitoring: alert if the last good backup is older than 26 hours or a drill failed.
* The scripts exist (`infra/backup/backup.sh`, `restore_drill.sh`, `docs/BACKUP-RESTORE-DRILL.md`) but their **encryption, off-site
  upload and `mc` steps have never run for real**. Run them against a real bucket and report.

### 9.3 Deployment

* `docker-compose.prod.yml` and nginx config exist and have **never run**. Run them on a Linux VM with TLS, real SMTP, S3
  and Redis; run `verify_deployment.py`. Report every problem.
* Zero-downtime migrations (expand → migrate → contract). Health checks, resource limits, non-root containers (present),
  log shipping to a central place, Sentry (or equivalent) connected, metrics with `METRICS_TOKEN`, uptime monitor, status page.
* Staging environment identical to production; CI builds and pushes images; manual approval to promote.
* Secrets management, rotation procedure, access control to servers, and an **incident runbook** (who, how, templates for
  communication).
* A **background worker** process (scheduler) must run persistently outside the web process (trial evaluation, subscription
  reminders, outbox, audit anchoring, expiry of applications). Today the scheduler library may be absent in a dev setup (a
  startup warning says so); make production fail loudly if the scheduler is not running.

---

## B10. Performance and load

* Create a **load test** (k6 or Locust) with realistic mixes: 80 % public verifications, 15 % dashboard reads, 5 % issuance. Ramp
  to 10× the expected load; record p50/p95/p99, error rate, CPU, memory, database connections.
* Profile the slowest endpoints; add indexes; remove N+1; cache safe reads; tune the connection pool and worker counts.
* Public verification must stay fast while a big batch is being stamped (isolate heavy work).
* Frontend: bundle sizes, route-level code splitting, image optimisation, font loading, caching headers; measure Lighthouse
  on public pages (target 90+ performance and accessibility on mobile).
* Report numbers before and after; propose only changes with measured benefit.

---

## B11. Code quality, tests, documentation

* Run the linters and fix new classes of issues; keep `ruff.toml` strict; add frontend lint rules for hooks and accessibility.
* Remove duplicate logic; name things clearly; delete dead code only after proving it is unused.
* Replace remaining `date.today()` with explicit UTC dates; review blanket exceptions; keep lazy imports only where a
  circular import truly exists, with a comment.
* Add end-to-end browser tests for the five critical journeys: apply and get approved; issue a batch and download the print PDF;
  verify by ID, upload and QR; holder logs in and downloads; admin edits a plan and the institution sees it.
* Keep docs accurate: `docs/KNOWN_ISSUES.md`, `ENDPOINT-INVENTORY.md`, `USER-GUIDES.md`, this file. Add a **one-page "How a
  registrar issues documents"** guide with screenshots, and a **runbook** for the super admin.
* Move internal notes out of the repository before it is made public; keep a clean public README.

---

## B12. Challenges: things the owner may have forgotten (propose each; do nothing without consent)

1. **Email verification of applicants** (B2) and an **application status page**.
2. **Application expiry and reminders** (B2/B3).
3. **Announcement audiences, severity, scheduling and read tracking** (B3).
4. **Outbox for all emails** with a dead-letter view (B9).
5. **Audit-head anchoring** to detect tail deletion (B4).
6. **MFA recovery codes and break-glass** (B4).
7. **Re-authentication for dangerous admin actions** (B3/B4).
8. **Holder-facing verification card and share link with expiry** (B7).
9. **Employer bulk verification** (B7).
10. **Document templates for the stamp** (institution logo on the stamp; optional).
11. **Watermark or microtext on the stamped page** to resist "real QR on a fake paper" (flagged earlier as a real gap; discuss
    options: visible seal, invisible hash mark, short URL printed beside the QR so a human can type it).
12. **Short verification code** printed with the QR (for typing when scanning fails).
13. **Offline/SMS verification** for poor connectivity (research and cost).
14. **Data export/portability for institutions** (they leave with their data) and a **closure process**.
15. **Status page and in-product maintenance banners** (uses announcements).
16. **Webhooks/API keys for institutions** that want to integrate their student systems (scoped keys, rate limits, audit).
17. **Delegated issuance with spending limits** (registrar can issue up to N per day).
18. **Anomaly detection** (sudden spike of issuance, many verifications of one document from many countries, repeated tamper
    results) with alerts.
19. **Accessibility audit by a real user** and **usability test with three real registrars** doing the B5 flow while you watch.
20. **Legal pack:** terms of service, privacy policy, data-processing agreement for institutions, cookie notice.
21. **Business continuity:** who can operate the system if the owner is unavailable (documented access, break-glass).
22. **Localisation** (French, Kinyarwanda) with community review.
23. **Multi-document bundles** (one holder, several documents verified together).
24. **Credential expiry and renewal** workflow for licences.
25. Anything else *you* judge important after studying the code. State why, and the cost.

---

## 11. Questions you must ask the owner (with the best-practice default if no answer)

Ask them in batches, never all at once. If the owner says "decide", use the default and record it.

| # | Question | Default |
|---|---|---|
| 1 | Review time promise for applications? | 2 working days; reminders at 3 and 7 days |
| 2 | Expire untouched applications? | After 30 days, with emails at 14 and 28 |
| 3 | Require applicant email verification? | Yes |
| 4 | Admin session length and idle timeout? | 1 hour idle, 8 hours absolute, MFA after recovery codes |
| 5 | Announcement default duration? | 7 days, info severity |
| 6 | Holder session length? | 8 hours, revocable |
| 7 | Monthly allowance counted from? | The payment date |
| 8 | Retention of uploaded originals and batch records? | 90 days for batch temp files; documents kept for the life of the institution |
| 9 | VAT on invoices? | Ask the accountant; make it a setting |
| 10 | Expected scale (institutions, holders, documents/year)? | Plan for 100 institutions, 200,000 holders, 100,000 documents/year |
| 11 | Hosting location and provider? | One region near users, with a second region for backups |
| 12 | Who is on call? | Name two people; define hours |
| 13 | Languages first? | English now, French and Kinyarwanda next |
| 14 | Payment methods beyond mobile money and bank? | Stripe only after sandbox proof |
| 15 | Public statistics on the home page? | Yes, cached and rounded |

---

## 12. Report templates

### 12.1 Findings report (before changing anything)

```
BATCH <id> — <name>                          Status: FINDINGS
Scope examined:      <pages / routes / tables>
Method:              <what you ran, tools, data>
CONFIRMED GOOD (no change):
  - <item> [VERIFIED] — how checked, what seen
PROBLEMS:
  P1 <title> — severity (critical/high/medium/low) — evidence [tag] — impact
PROPOSALS (each needs consent — written in plain, clear format so the owner understands fully without technical jargon):
  A1 <change described in plain English> — why — files/areas touched — risk — test plan — undo plan — effort
OPEN QUESTIONS for the owner (with your recommended answer):
  Q1 ...
NOT CHECKED (and why):
```

### 12.2 Done report (after approved changes)

```
BATCH <id> — <name>                          Status: DONE (awaiting owner's go for next batch)
Approved items done:  A1 ✓ A3 ✓  (A2 skipped by owner)
Evidence:  commands + results, test counts before/after, screenshots, measured numbers
Regression check: <full suites run, results>
Docs updated: <list>
Remaining / follow-ups:
Commits (plain English): <list>
```

### 12.3 Commit style

Plain, short, grouped by purpose, in the owner's identity, for example: *"Registration: add email verification code before
the application reaches the super admin"*. One purpose per commit. Never mix unrelated work.

---

## 13. Final acceptance (the system is "production ready" only when all are true)

* Every batch reported **DONE** with evidence, and the owner agreed.
* All suites green in CI; the five end-to-end journeys pass; no open-route regressions.
* Load test results meet the budgets in G4 with headroom; no critical or high findings remain.
* A full **restore drill** from real off-site backups succeeded within the stated RTO/RPO, and the audit anchor matched.
* The system ran for at least a week in a staging environment that mirrors production, with real email, storage and TLS.
* Three real registrars completed the bulk flow unaided; one holder and one verifier completed theirs; findings fixed.
* Legal documents, runbooks and user guides exist and are accurate.
* The owner has a one-page summary of what is good, what changed, what remains, and how to operate it.

---

## 14. Reminder, repeated on purpose

**Upgrade, do not rebuild.** Verify before you judge. Propose before you change. Wait for consent. Report before you move on.
Where something is already good, prove it and leave it alone. Where something is weak, fix the weakness, not the style. Keep
the approved look. Make the main journey, issuing documents in bulk with one clear path from list to printed pages, the
easiest thing in the product. Protect every holder's privacy. Make it very fast, make it reliable, secure, quality of high level, make it boring to operate. 


---

## 15. The prototype is the target design (B13: what to port)

> **Read this with `prototype/README.md`.** The owner has approved the prototype's look and behaviour as the way the real
> system should be. It is a front-end simulation: your job in B13 is to bring the *behaviour* to the real system (real
> backend, real database, real security), keeping the real system's strengths (signing, audit chain, tenant isolation,
> tests). Port area by area, report after each, and wait for consent as always. Where the real system is already equal or
> better, write a "confirmed" entry and change nothing.

### 15.0 The prototype as it is now, in plain words

This is a description of what you see when you run `prototype/` today. Read it first; 15.1 onward says what to do about it.

**What it is.** A clickable simulation of the whole system with three areas sharing one pretend platform kept in the browser: the **public site**, the **institution portal** and the **platform (super admin) portal**. An action in one place shows up everywhere else. Issue a class and the register, QR list, tracking, history, dashboard, reports and audit trail all change. The page opens on the public home page; the top menu has Home, Verify, Institutions, How it works, Platform and Register institution.

**The Platform page.** It shows the fourteen capabilities by name (no "Module 1, 2, 3") in four groups, and each card opens the working screen.

#### The public site

* **Verify** has three ways in: type the document ID, upload the file, or scan the QR. The result is one of *Verified*, *Revoked*, *Replaced by a newer copy*, *Tampered*, *Pending* or *Not found*, each with a plain "why" line. The holder's name is masked. An uploaded file is fingerprinted (real SHA-256); a registered ID with a different fingerprint is shown as *Tampered*.
* **Report a problem** on any result creates a dispute that the platform team sees.
* **Register institution** is a three-step application (details, evidence including the accreditation document, review and password). It appears in the platform's list of applications at once.

#### The institution portal (what a registrar or administrator does)

1. **Overview** shows what needs attention (with links), this month's usage against the plan, issued / pending / verifications / tamper cards, charts, announcements and a maintenance banner.
2. **Bulk issuing** is five steps with a progress bar, and nothing is issued until the last button:
   * **Upload.** Drop many certificate PDFs (a sample set is available behind the presenter switch).
   * **Match people.** Each file is matched to a person on the student register by name. The list is grouped *All / Needs a choice / Ready / Left out*. Each row can **Choose person** (the whole register, A to Z, searchable), **Leave out**, or **Same for many**. **Put back** returns a file that was left out. **Leave out the N unmatched** clears every unresolved row at once. Uploaded files match people already on the register (typed in or imported by CSV); anyone not on the register must be added first.
   * **Same for many.** One certificate, many people (or everyone with no name on it): search or filter, tick people, choose the type. One document per person is created, each with its own ID, signature and QR code.
   * **Add QR codes.** Choose one of four corners and one of three sizes. A paper preview shows the page and the QR inside its margins; you can flip through the documents.
   * **Preview.** Each document is shown as it will be printed. Only the QR code is placed on the paper, with the document ID as a tiny line at the foot. The preview and the real PDF use the same numbers, so they match. You can mark documents as checked, go back to change the QR position, then press **Generate N documents**.
   * **Download.** Tick the documents you want, then get a **ZIP of separate PDFs**, **one PDF to print** (sorted by name) or a single file. It warns when something was left out.
3. **Single issuance** is the one-by-one route: pick the holder and type, upload, choose the QR corner. A registrar submits for approval.
4. **All Credentials** has search, type and status filters, paging and a detail drawer (metadata, signature, fingerprint, QR, history timeline). From there you can **revoke** (reason required) or **reissue a corrected copy** (the old one then shows as *Replaced*). Credential types can be added, switched off and given a validity.
5. **Pending approvals** is a queue with a checklist and approve or reject (reason). The menu badge follows the real count.
6. **QR Code Management** has counts, a table, a link panel, regenerate with a confirmation and QR history. **Signing & Keys** shows the active key, its fingerprint, rotation (old key kept) and signing activity. **Tamper detection** has *Run bulk validation* with progress, and for each alert **Restore from signed backup** or **Revoke**.
7. **Credential history**, **Tracking**, **Reports**, **Verifications** and **Audit trail** each have search and filters. Reports export CSV, Excel and PDF. The audit trail has an **integrity check** that names the first broken entry.
8. **Team Users** has add, edit, reset password, deactivate/reactivate and remove, with the owner and the last administrator protected, plus roles and permissions, live sessions (sign out) and access history. **Student register** has add, edit and remove (removal is refused when documents exist), CSV import and a template. **Support** is a two-way conversation with the platform team. **Plan & Billing** shows monthly plans only.

#### The platform portal (what the super admin does)

* **Overview** has an attention list (applications, tamper alerts, maintenance), counts and recent platform activity.
* **Institutions** has tabs *Pending / Approved / Suspended / Archived*. The admin can approve (with the four-point checklist and the application evidence on screen), reject, request information, suspend and reactivate with reasons, **Add institution** directly, **Edit details** (code, type, contact) and **Archive / Restore**. Archived institutions cannot issue, but everything they issued still verifies.
* **All Users** is platform-wide with filters, paging and export; it can create, edit, reset a password, disable or enable and remove users, and never the last administrator.
* **Payments & trials**: confirming a claim starts the plan at once and the institution sees it. Plans (price, documents, users) are editable. An institution's plan can be changed by hand, free with a reason or as if paid.
* **Disputes** has *Open / Resolved* tabs and outcomes *no action / reissue / revoke* with findings; the effect on the document is immediate.
* **Announcements** have severity, audience, an end date and a sentence saying who sees it and until when; they reach the dashboards and the public banner and can be withdrawn.
* **Messages** is an inbox with threads; the answer shows up on the institution's Support page.
* **Security & MFA** has the MFA requirement, one-time **recovery codes**, idle timeout and admin sessions.
* **System Administration** has a health check, **maintenance mode** (issuing paused for every institution, verification stays online), backups with a restore drill, API keys (secret shown once) and scheduled jobs.

#### Real and simulated

Real in the browser: SHA-256 fingerprints, the QR drawn into the PDF, PDF and ZIP writing, matching, the hash-chained audit trail and all form validation. Simulated: sign-in, email, payments, the camera, storage, signing keys and backups. State survives a refresh and clears when the tab closes. Helpers for presenters (alter a record, sample files, reset) are hidden unless switched on with Ctrl + Shift + D.

### 15.1 How to port safely

1. Run the prototype and walk `prototype/PRESENTATION-GUIDE.md` once. Then walk the same story on the real system and list every difference.
2. For each row of the table below: decide *same / better / worse* than the real system (evidence tags), propose the smallest change, and wait for consent.
3. Keep the real system's backend rules (validation on the server, tenant checks, audit, idempotency). The prototype's checks are demonstrations of the *user experience*; every one of them must also exist on the server.
4. Do not copy prototype code blindly. It writes simple PDFs and keeps everything in the browser. Re-implement against the real API and the real PDF stamping.
5. Add an automated test for each ported behaviour (the prototype's behaviours are the acceptance criteria).

### 15.2 Standards the prototype demonstrates (apply them everywhere)

| Standard | What it means in practice |
|---|---|
| **Name capabilities, never number them** | The overview page ("Platform") groups the fourteen capabilities under four headings by name. Screens and menus never say "Module 3". |
| **Every list is searchable, filterable, paged and exportable** | Search box, 2 to 4 filters, "N of M" counts, Previous/Next, CSV export of exactly what is filtered, a clear empty state. |
| **Every entity has full CRUD (or archive)** | Create, Read, Update and Delete/Archive, each with validation, a confirmation for destructive actions, an audit entry, and an immediate effect. Where deleting would orphan history (a student with documents, an institution), refuse or archive and say why. |
| **Protect the last administrator** | The last active administrator of an institution, and of the platform, cannot be disabled or removed. |
| **Validate where people type** | Names: letters, spaces, dots, apostrophes, hyphens. Student/registration IDs: letters, digits, space, dot, slash, hyphen. Emails: valid and unique. Codes: capital letters and digits. Error text appears under the field in plain words, and the button stays disabled until the form is valid. The server repeats every rule. |
| **Say what happened and what is next** | Every action ends with a confirmation sentence that states the effect ("Removed and signed out everywhere; past actions stay in the audit trail"). |
| **Reasons are required for serious actions** | Revoke, reject, suspend, resolve a dispute: a written reason (minimum length), stored in the audit trail. |
| **Multi-step work shows a progress bar** | Bulk issuing: Upload, Match people, Add QR codes, Preview, Download. Back never loses work. Nothing is issued until the last "Generate". |
| **A way out of every blocked step** | A disabled button always has a visible explanation and a visible way forward ("Leave out", "Put back", "Leave out the N unmatched"). |
| **No placeholder or demo wording in the product** | Helpers for presenters live behind a switch (Ctrl+Shift+D) and are off by default. |
| **Labels are linked to their fields** | `label for` / `id`, so screen readers and tests find fields by name. |
| **Live counters** | Menu badges (pending approvals, applications) follow the real counts. |
| **State is shown, not hidden** | Maintenance mode, trial/plan usage, tamper alerts and open disputes appear on the screens that depend on them. |

### 15.3 The port list

"Prototype" names where to see it; "Action" is what to do in B13. Treat "Real system today" as a starting guess to verify, not a fact.

#### Public

| Area | Prototype behaviour | Real system today (verify) | Action |
|---|---|---|---|
| Platform overview page | Fourteen capabilities in four named groups, a flow strip, no numbers | Home and trust pages exist; no grouped overview | Add the page (or fold the groups into the public "How it works") |
| Verify by ID, file or QR | One page, three tabs; result states Verified, Revoked, Replaced, Tampered, Pending, Not found with a "why" line; **holder name masked** | Same three methods and masking exist | Confirm; add the "why" line and the Replaced state if missing |
| Uploaded-file check | The file's SHA-256 is compared; a registered ID with a different fingerprint is **Tampered** | Hash and signature checks exist | Confirm with tests; make the message plain |
| Scanner | Looks for a code and finds one; typing the ID is the fallback | Camera scanner exists | Confirm on iOS and Android |
| Report a problem | Any result with a document offers "Report a problem"; it creates a **dispute** the platform sees; an open dispute shows a notice on the result | Dispute route exists for revoked documents | Offer it on every result; show the notice while open |
| Institution application | Three steps with evidence, review, confirm password; applications appear in the admin list at once | Three-step form built | Confirm; see B2 for the missing steps (email verification, status page, expiry) |

#### Institution portal

| Area | Prototype behaviour | Real system today (verify) | Action |
|---|---|---|---|
| Overview | "What needs your attention" list with links; monthly usage bar against the plan with a firm-limit note; issued/pending/verifications/tamper cards; issued and verified charts for six months; mix of verification results; live announcements; maintenance banner | Overview with onboarding checklist; no trial/plan usage, no attention list | Port all; this is the highest-value screen (B6) |
| Bulk issuing: Upload and match | Sample file, drop zone, grouped list (All / Needs a choice / Ready / Left out), per-row **Choose person, Leave out, Put back, Same for many**; **Leave out the N unmatched**; person list is the whole register A to Z with search | **DONE 2026-10-17** (see section 16). Also: a "For many" filter, blank / unreadable / identical-copy handling | Confirm with a real batch |
| **One certificate for many people** | "Same for many": search/filter by programme, pick people (or everyone), choose the type; creates one document per person, each with its own ID, signature and QR | **DONE 2026-10-17**: one source PDF, a signed, stamped copy per person; allowed only when asked for and only inside one batch (`shared_source_of`) | Confirm with a real batch |
| Add QR codes (own step) | Four-corner thumbnails, three sizes, a **paper preview** showing the page and the QR inside the margins; flip through documents | **DONE** (four corners **plus placed by hand**; real-page simulation from the server). Sizes **not built** | Add sizes only if the owner still wants them |
| Preview | Each document as it will be printed (QR only on the paper, ID as a tiny foot line); mark as checked; "QR position" to go back; **Generate N documents** | **DONE**: table, per-document simulation, mark as reviewed, Edit, back to matching or to the QR place, quota line | None |
| Download | Tick the documents wanted: ZIP of selected, one PDF to print (selected, sorted by name), per-row PDF; warns if anything is left out | **DONE**: tick documents; ZIP or one PDF to print for the ticked set; per-row PDF | None |
| Single issuance | Holder pick, type, upload, QR corner; registrar submits for approval | Exists | Confirm |
| All Credentials | Search; type and status filters; counts; paging; row actions; detail drawer with metadata, signature and hash, QR, **history timeline**; revoke with reason; **reissue corrected copy**; credential types (add, enable/disable, validity) | Register with filters exists; reissue and types vary | Port the detail drawer, reissue and types management |
| Pending approvals | Queue, checklist, approve/reject with reason, effect immediate; menu badge live | Exists | Add the live badge |
| QR Code Management | Counts (active, retired, revoked, scans); table with filters; QR preview; link panel; download reference; copy link; regenerate with confirmation; QR history; "generate for all eligible" | Basic | Port |
| Signing & Keys | Active key, fingerprint, algorithm, rotation (old key kept); signature association (pick a credential, see key, check signature now); signing activity | No read-only key page | Build the read-only key page (a known gap) |
| Tamper detection | Valid / suspicious / revoked counts; **Run bulk validation** with progress; tamper alerts with **Restore from signed backup** and **Revoke** | Validation logic exists; no screen | Build the screen on the existing checks |
| Credential history | Event table with search, event type and date filters, CSV; click a row to open that credential's timeline | Audit log only | Port |
| Tracking | Pipeline counts (awaiting approval, issued, verified by others, revoked); progress bars per row; last check | Not present | Port |
| Reports | Management summary (by type, department, results, method), issuance/verification/audit tabs, period presets, export CSV/Excel/PDF, schedule by email, history | Reports exist with filters | Port the summary tab and scheduling |
| Verifications | Trend chart, filters (result, method), export | Exists | Add the filters |
| Audit trail | Search, category and date filters, paging, **integrity check** that names the broken entry, CSV with each entry's fingerprint | Chain and verifier exist | Add the screen button and the plain-language result |
| Team Users | Search and role filter; **Add, Edit, Reset password, Deactivate/Reactivate, Remove**; owner protected; tabs for roles and permissions, live sessions (sign out), access history; no password is emailed | Team management exists | Fill CRUD gaps; add sessions and access history tabs |
| Student register | Search; **Add, Edit, Remove** with validation; removal blocked when documents exist; CSV import and template | Registry and CSV import exist | Add edit/remove with the same rules; make the CSV import follow the same required fields (B5) |
| Support | Conversations: the institution writes, the platform answers, the answer appears on the institution's screen; reply back | Contact widget exists | Build the two-way thread |
| Plan & Billing | Monthly plans only; firm limit; trial 90 days or 150 documents, whichever first | Done in the real system. Now reached from the **account menu** (the person's name, top right), together with **Usage**, Settings & Logo, Change password and Terms; none of them are in the sidebar any more | Confirm wording matches |

#### Platform administration

| Area | Prototype behaviour | Real system today (verify) | Action |
|---|---|---|---|
| Overview | Attention list (applications, tamper alerts, maintenance), counts, recent platform activity, institution summary | Overview exists | Add the attention list and live tamper count |
| Institutions | Pending/Approved/Suspended/**Archived** tabs; **Add institution** (direct onboarding), **Edit details**, **Archive/Restore**; application evidence shown (type, registration number, accreditation body, document); four-point checklist; approve, reject, request info, suspend with reasons | Pending/approved/suspended/archived and the checklist exist | Add direct onboarding and edit details; show evidence in the modal (done in B2) |
| All Users | Platform-wide table; filters (institution, role, status); paging; export; **Create, Edit, Reset password, Disable/Enable, Remove**; last administrator protected; role permissions editor | List and create exist | Add edit/remove, filters, last-admin rule |
| Payments & trials | Claims confirm/reject; **confirming starts the plan at once** and the institution sees it; plan editor (price, documents, users) with ladder rules; change an institution's plan (free with a reason, or as if paid); trial pause/extend | Done in the real system | Confirm the immediate effect |
| Disputes | Open/Resolved tabs; outcome choices (no action, reissue, revoke) with findings; effect on the document is immediate | Dispute route exists | Port the outcomes and the screen |
| Announcements | Severity (information, warning, critical), audience (institutions, public, both), end date, **a sentence stating who sees it and until when**, withdraw, seen-by counts; reaches the dashboards and the public banner | **DONE 2026-10-17** except seen-by counts: severity, audience, live preview, the reach sentence, dismissible banners (critical cannot be closed), a public banner under the top bar | Seen-by counts need read tracking (not built) |
| Messages | Inbox with search/unread filter; threaded conversation; answer reaches the institution | Support messages exist | Port the thread |
| Security & MFA | MFA requirement with confirmation to turn off; **recovery codes** shown once; idle timeout; admin sessions with sign out; "sign out all others" | MFA exists; no recovery codes | Build recovery codes and the break-glass note (a known gap) |
| System Administration | Service health check; **maintenance mode** (pauses issuing, keeps verification, banner everywhere); backups with restore drill; API keys (secret shown once, revoke); scheduled jobs table; security policy summary | Health endpoints; backup scripts | Build the screen; maintenance mode needs real enforcement on issuing routes |
| Audit trail (platform) | Platform-wide, with an Institution column | Exists | Add the column |

### 15.4 Cross-cutting behaviours to reproduce exactly

1. **The same numbers everywhere.** A credential issued appears in the register, QR list, tracking, history, dashboard, reports and audit trail at once. Use one source of truth per fact; no screen keeps its own copy.
2. **Preview equals print.** One module defines the page geometry (margins, QR size, text band) and both the preview and the PDF use it. Test it by rendering a stamped PDF and checking the QR sits fully inside the page in all four corners and all three sizes.
3. **The QR stays small and alone.** Only the QR code is placed on the page, with a margin; the document ID is a small foot line. No label box over the document.
4. **Presenter tools off by default.** Nothing in the product says "demo" or "try an example".
5. **Maintenance mode** blocks issuing everywhere (server-side, with a clear message), and never blocks verification.
6. **Removal rules.** Remove only what has no history attached; otherwise archive. The audit entry says what stays.
7. **Reasons and confirmations** exactly as in 15.2.

### 15.5 Suggested order for B13 (each step reported before the next)

1. Bulk issuing: steps, matching actions, Same for many, QR step, paper preview, selection downloads.
2. Institution Overview and the register/tracking/history screens.
3. Verify result states, Report a problem and disputes end to end.
4. Tamper detection, Signing & Keys, QR Code Management.
5. Team Users, Student register and Support threads.
6. Platform: Users, Institutions (add/edit/archive), Announcements, Security recovery codes, System Administration with real maintenance mode.
7. The Platform overview page and a final comparison walk of `prototype/PRESENTATION-GUIDE.md` on the real system.

### 15.6 Acceptance for B13

* The walkthrough in `prototype/PRESENTATION-GUIDE.md` can be performed on the real system with no step missing.
* Every behaviour in 15.3 marked "Port" has an automated test, and the end-to-end journeys in B11 still pass.
* Nothing the real system already did better (server-side validation, tenant isolation, signing, audit chain, backups) was weakened.
* The owner has seen the result screen by screen and approved it.

---

## 16. Status log (newest first; read this before anything else)

### 16.4 2026-10-17 (after the owner tried it on the real data): fixes found by real use

What the real database showed, and what was done. Each item was checked against real rows, not assumed.

| Finding on the real data | Cause | Fix |
|---|---|---|
| Plans showed "per month" but a payment started a **one-year** period (AUCA ended Sept 2027) | Starter, Growth and Institutional were stored as yearly (365 days, interval "year"); the monthly price is kept as one tenth of `price_annual_rwf` | Migration `20261017_0003` makes the three plans monthly (30 days) and shortens any paid period granted for longer; the seed matches; `plan_payment_terms` ignores "annual" (billing is monthly only). Real DB migrated; AUCA's period now ends 28 Oct 2026 |
| Verifications cards (Total 162, Verified 105, Not found 0, Revoked 8) did not add up | The summary returned only three outcomes; 34 tampered, 13 disputed and 2 older "VALID" entries were in the total but not on any card | `summarize_verification_outcomes` counts every outcome; cards for Tampered, Disputed, Expired, Other; clicking a card filters the list; the filter "Verified" includes the older "VALID" label |
| Usage showed 0 of 150 although 27 documents exist | The 27 were issued before the plan started (28 Sept); by rule they are not counted | The page now says so: when counting started, how many earlier documents are excluded, any carried-over documents |
| Tamper check flagged 9 documents as not matching their signature, 2 as unreadable | Real, not mocked. The 9 are older documents (no signed snapshot) whose signatures verify under **no** key AUCA holds (current or retired) and under no earlier payload layout; no edit is recorded for them. Most likely AUCA's signing key was replaced in the past without the old public key being kept. The 2 unreadable have no file on disk (and 2 more files are missing; 4 of 26 stored files cannot be read) | Findings now explain the likely cause from the record's own history; documents with no stored file are counted as "record only"; wording is "Signature does not match". The safe remedy for real data is to reissue or revoke them. The current code already keeps the old public key on every rotation |
| "0 documents registered & stamped" shown as a success, with a raw "Already registered - existing ID: …" | The result screen always used the success headline; failures carried no file or person | Headline now says "Nothing was registered" (red) or "N registered, M need attention"; every failure names the person and file, explains in plain words, links to the existing document, and "Back to the batch to fix these" sets the failed ones aside |
| An exact file already registered was only discovered after pressing Generate | Duplicate check ran at registration only | Matching now flags it ("Already registered as ID …"), set aside, never put back (`already-registered`, same rule as registration: a deleted record still counts) |
| Validity sentence read "Every document in this batch valid until…" | Missing word | "is valid until …" |
| Red "1 Issue" badge in the browser | A browser extension (Grammarly) adds attributes to `<body>` before React loads | `suppressHydrationWarning` on `<body>` |
| Phone: Team Users page wider than the screen | A hidden "Actions" label (`sr-only`) in the table header sat outside the scrolling area | Header cell made `relative`. NOTE for tests: on a phone the page reports its own width as the content width, so overflow must be measured against `document.documentElement.clientWidth` (all e2e checks now do) |

New or changed behaviour: revoking is two steps (reason, then a plain final warning); Team Users is one line per person with a "⋯" menu, labelled temporary-access form with 1 day / 1 week / 30 days and real limits; Reports has Summary, Issuance, Verification and Audit tabs with period export and print/PDF (departments and shares added; "issued" no longer counts submissions still waiting for approval, which are reported separately); the platform administrator can change their own password in Security and is sent there after a break-glass reset; payments tell the platform administrator exactly which settings are missing.

**Platform administrator recovery (break-glass).** `scripts/reset_super_admin_password.py` (logic in `break_glass_service.py`, procedure in `docs/BREAK_GLASS.md`). There is deliberately no email reset for platform administrators. `.env` `SUPER_ADMIN_PASSWORD` is only the starting password; `FORCE_SUPER_ADMIN_PASSWORD_RESET` (default off) would overwrite it on every restart if switched on.

**Payments.** Institutions see "Payment instructions are not available yet" until the server has `BILLING_CHARGES_ENABLED=true`, `BILLING_COMPANY_NAME`, and `BILLING_MOMO_NUMBER` or `BILLING_BANK_ACCOUNT` (and `BILLING_COMPANY_TIN` for invoices). In the real `.env` the company and payment values were absent. The admin Payments & trials tab now lists what is missing (`GET /admin/billing/payment-setup`).

**Reports not built:** scheduled email delivery of a report (needs a schedule store and the email outbox), an "uploaded file / QR / typed ID" breakdown (the verification log does not record how a check was made).

**Top-up pricing suggestion (not built).** Price a top-up document at the institution's current plan's per-document price (Starter 15,000 / 150 = 100 RWF; Growth about 86; Institutional about 86), in packs of 50 / 100 / 200, editable by the platform administrator. Rule: it adds to `carried_documents`, counting is not restarted, and the end date becomes the later of the current end and 30 days from payment.

### 16.3 2026-10-17 (end of day): tamper check screen, durable holder emails

**Tamper check (done).** `/dashboard/integrity` ("Tamper check", administrators only, in the sidebar) re-checks every live issued
document of the institution, 100 at a time with a progress bar (`POST /documents/integrity-check`, `integrity_service.py`). For
each document it re-reads the stored file (ignoring the "checked recently" cache) and runs the same authenticity check used by
public verification (`verification_service._issued_authenticity`: stored file hash, digital signature, signed snapshot belongs to
this document), and also flags a **blank original**. Findings are listed with the reason and a link to open the document to
review or revoke it. It is read-only and audited (`integrity.check_run`). Tests: `tests/test_integrity_check.py`,
`e2e/integrity.spec.ts`. Not built: a scheduled run, an email when something is found, and "restore from signed backup".

**Issued-document emails are durable (done).** The "your credential has been issued" email to each holder (verify link, student
portal link where the official PDF can be downloaded) used to be sent on a background thread with no retry, so a failed send
was lost. It is now queued on the email outbox (`outbox_service.queue_document_issued_notice`) in the same transaction that
issues the document, and the 30-second outbox worker retries it (attempts at once, +1 minute, +5 minutes, then marked failed).
This covers bulk issuing, one-by-one issuing and approval of a registrar's submission. "Issue-and-send" therefore **already
exists** in this form; what is still missing is a holder email that includes the PDF or a one-click personal link (see ideas).

**A fake file with a copied QR is caught by its bytes (proven by test).** Uploading a PDF that carries a real DDVS stamp (QR and ID)
copied onto a different page can never verify: the file's SHA-256 differs from the registered stamped file, so the result is
"Tampered" naming the real document it imitates (or "Not found" if it carries no registered ID). A one-byte change to the genuine
file is caught the same way. Test: `tests/test_blank_pdf_guard.py::test_a_fake_certificate_carrying_a_real_qr_and_id_is_caught_by_its_bytes`.
The separate "paper check" (type the printed name, get yes or no) exists only for printed papers, which cannot be uploaded.

**Home page example (done).** `components/home/VerifyDemo.tsx`, shown in the hero on wide screens (not on phones). It loops a short
example (type an ID, then upload a PDF, each ending in "Valid"), is labelled "Example only · not a real document", has a close
button whose choice is remembered on the device (`ddvs.hideHomeDemo`), pauses on hover and keyboard focus, and shows a still
finished result when the device asks for reduced motion. Test: `e2e/home-demo.spec.ts`.

### 16.2 2026-10-17 (later the same day): usage counting, batch validity, how a file is judged

**Usage is counted from the payment date (done).** Before: a paid plan counted every document created since the **1st of the
calendar month**, wherever the payment fell. So documents issued during the free trial used up the new plan's allowance, and the
allowance restarted on the 1st in the middle of a paid period. Now (`billing_service.counting_since`): a paid plan counts from the
start of the paid period, which is the day the payment was confirmed; the free plan and complimentary grants still use the
calendar month; an early renewal (new period starts in the future) counts from the start of the period running now. Tests:
`tests/test_document_allowance.py`.

**A document counts when it is issued or approved, never when merely submitted (done).** A registrar's submission waits for an
administrator (status `pending_approval`): it has no stamp, no QR and cannot be verified. It does not use up the allowance; it
counts at the moment it is approved, so a rejected submission costs nothing. An administrator's own batch counts when it is
generated. The free trial already worked this way (`docs_issued_count` rises on issue or approval); paid plans used to count the
row at submission, which is what was changed. The Usage page says so.

**Early renewal (done).** Renewing the same paid plan before the period ends keeps everything that was paid for: the unused days
(the new 30 days are added after them) and the unused documents (`institution_subscriptions.carried_documents`, migration
`20261017_0002`). The new period's counting starts at the payment, so the allowance is the plan's own limit plus what was left,
used from zero. Example: Starter (150), 40 used, renew with 20 days left gives 150 + 110 = 260 documents and 50 days. Renewing
after the period ended carries nothing; changing to a different plan carries nothing (the old rule: a new period starts at once).
The limit shown everywhere is `billing_service.effective_document_limit`. The same field is how a **top-up** will work: a top-up
adds its documents to `carried_documents` (10 left + 100 bought = 110), counting is not restarted, and the end date becomes the
later of the current end and 30 days from the payment.

**Batch validity (done).** The Preview step has one choice for the whole batch: never expires, until a date (end of that day), or
**after a period the person types** (any whole number of months or years, up to 50 years, counted from today; 31 January plus one
month is the last day of February). It travels as `expires_at` on every assignment; the server checks it (future, within 50 years) and
stores it with each document, after which verification shows Expired. One-by-one registration already had this under "Advanced
options". The CSV import still has no validity column.

**How a file uploaded to the public verify page is judged** (so nobody has to re-derive it)

| What is uploaded | Result | Why |
|---|---|---|
| The exact stamped PDF DDVS issued | Verified (then signature, status, expiry, key checks) | SHA-256 of the stamped file equals the registered one |
| That PDF with anything changed, but its DDVS ID still in the text | Tampered, naming the document | The ID is found in the text; the hash differs |
| The unstamped original used at registration | Tampered ("not the official stamped credential") | Matches an internal copy only |
| Words but no DDVS ID or QR, or another registry's QR | Not found | Nothing in this registry matches |
| Another institution's genuine stamped PDF | Verified, shown with **that** institution's name | It is genuine; the issuer on the result is what the reader must check |
| A blank PDF | Not found, "this PDF is blank" | Nothing on any page |
| A printed paper that carries a copied QR or ID (cannot be uploaded; scanned or typed) | The real record is shown | Fixed by the **paper check**: the person types the name printed on the paper and learns only "matches" or "does not match" (`POST /verification/{id}/confirm-holder`, rate limited, never reveals the name, same answer for unknown IDs) |

Limits worth knowing: the public QR scan and the ID lookup show the real record for whoever's QR it is, so a fake document that
carries a genuine QR is exposed only if the reader compares it with the paper. The **paper check** on a verified result makes that
a one-step action (type the printed name, get yes or no). Still open, for later: print a short check code or the holder's name on
the stamp itself; show the official PDF beside the result when the institution allows it (`allow_public_pdf`). The holder always
has the official PDF in the student portal (`GET /student-portal/documents/{id}/pdf`, after the emailed code); staff can
download it from the dashboard; both keep working if a copy is lost.

### 16.1 2026-10-17: issuing flow, safety checks, account menu, announcements

**Owner decisions made in this round (do not reopen without a strong reason)**

* The bulk issuing screen must work like the prototype: five steps, matching with human decisions, one QR place for the whole
  batch, a preview, one "Generate", then tick what to download. Things the real system already did better were kept
  (recipient pre-selection, server-side search, 200 files / 100 MB limits, the authorisation checkbox, the registrar-versus-admin
  wording, real signing and stamping).
* A blank PDF must never become a credential. A match that rests only on a file name is never automatic.
* The QR place is **four corners or placed by hand**, chosen once for all documents in the batch.
* Account pages (Usage, Plan & Billing, Settings & Logo, Change password, Terms of Use, Sign out) live under the person's name,
  top right (like Claude's account menu), not in the sidebar. The routes did not change.
* A batch larger than what is left on the plan or trial can be **previewed but not generated**: "Generate" explains the numbers,
  offers "issue the first N now", "go back and choose", or the billing page. The server refuses it too, before issuing anything.

**What exists now, and where**

| Area | Where (all under `dvs-project/`) |
|---|---|
| Five-step bulk panel | `dvs-frontend/app/dashboard/documents/bulk/` : `CertificateMatchPanel.tsx` (orchestrator, upload, download), `MatchStep.tsx`, `ShareDialog.tsx`, `QrStep.tsx`, `QrPlacer.tsx`, `PreviewStep.tsx`, `QuotaDialog.tsx`, `StampPreview.tsx`, `BulkDialog.tsx` |
| Matching rules (pure, tested) | `dvs-frontend/lib/bulk-match.ts`, `lib/qr-placement.ts` |
| Single-document upload | `dvs-frontend/components/form/FileDropZone.tsx`, used in `app/dashboard/documents/new/page.tsx` |
| Blank-PDF check | `dvs-backend/app/services/upload_validation.py` (`pdf_is_blank`, `require_visible_content`), applied at register, approve and attach in `document_service.py`, and shown as "Blank PDF" in matching and on the public verify page |
| Matching decisions | `dvs-backend/app/services/certificate_match.py` (`empty-file`, `unreadable`, filename-only is `review`), `certificate_batch_service.py` |
| Same file for many people | `rows_from_assignments` (`shared` flag, honoured only if the file really goes to 2+ people) and `create_document_record(shared_source_of=…)`; the duplicate-PDF check still refuses a file registered in an earlier batch |
| QR place by hand | `dvs-backend/app/services/pdf_embed.py` (`normalize_position`, `stamp_box`) and `evidence_metadata.py` |
| Stamp preview (nothing saved) | `POST /api/v1/documents/bulk/stamp-preview` in `documents.py` |
| Allowance and batch pre-check | `GET /api/v1/documents/allowance` (`billing_service.document_allowance`); `register-matched` calls `check_batch_fits` and `assert_batch_fits_plan` before issuing |
| Account menu and Usage page | `dvs-frontend/components/dashboard/AccountMenu.tsx`, `lib/permissions.ts` (`ACCOUNT_MENU_ITEMS`), `app/dashboard/usage/page.tsx` |
| Announcements | `announcement_service.py`, migration `20261017_0001`, `GET /api/v1/public/announcements`, `components/AnnouncementBanner.tsx`, `PublicAnnouncements.tsx`, `AdminAnnouncementsTab.tsx` |
| Audit of old data | `dvs-backend/scripts/report_blank_documents.py` (read-only; lists issued documents whose original PDF is blank) |

**How it was checked** (all run on 2026-10-17; re-run before relying on them)

* Backend: `python -m pytest tests -q` (816 passed), `ruff check app --select F,E9`, `alembic upgrade head` / `downgrade -1` /
  `upgrade head` and `alembic check` on the scratch database `dvs_migrate_test`.
* Frontend: `npx tsc --noEmit`, `npx vitest run` (113 passed), `npx next build`.
* Browser: `npx playwright test` (60 passed, desktop-only ones skipped on the phone project). Two caveats: `admin-navigation.spec.ts` can time out once when four browsers load the dev server together; and `core-user-flows.spec.ts` test 2 (staff login form) does not mock the API, so it fails if something is listening on port 8000 but not answering (the login page waits on "Checking your session"). The API is mocked, so these prove the screens and flows, not the live server. They
  also assert that no step scrolls sideways at phone width. Set `SHOTS=<folder>` to save a picture of each step.
* Test-suite warning: `tests/conftest.py` replaces `validate_pdf_content` with a mock for every test. A test that needs the real
  validator must restore it (see `test_one_password_protected_file_is_named_and_the_others_still_match`).
* The real development database `dvs` was upgraded to `20261017_0002` on 2026-10-17 after a backup (`pg_dump`, kept in the session
  scratch folder, not in the repository). Every new database change needs `alembic upgrade head` once per environment, not per use.

**Why a blank PDF could verify (finding)**

Upload-verify returns Verified only for a file byte-identical to a stamped PDF the system issued, so a blank file that was never
registered cannot verify [CODE + test]. The likely cause of the demo incident is that a blank PDF had been **registered**: the
system accepted it, stamped page 1 and verified it correctly. It is now refused at registration, approval and attaching, and the
public result names a blank upload plainly. Documents registered before this fix are not checked automatically: run
`scripts/report_blank_documents.py` and revoke any it lists. A page whose only marks are drawn in white cannot be told apart
from content by this check.

**Deliberately NOT done (and why)**

* **Top-up packs** ("buy 100 more now"): needs a decision on price and on how it is paid (payments are confirmed by a person
  today; Stripe is untested). The owner confirmed the arithmetic: 10 left + 100 bought = 110. Proposed rule if approved: a top-up adds its documents to what is left and restarts a 30-day period from the confirmation
  time; recorded as its own billing record; audited; confirmed by the super admin like other payments.
* (Moved to "done" in 16.2: usage is now counted from the payment date.)
* **QR sizes** (small/normal/large), **warning when a corner covers text or a seal**, **seen-by counts** on announcements,
  **moving or timed cards** (a moving notice hurts people who need reduced motion; banners that end on a date do the same job).
* **Prototype modules without a real screen yet**: Signing & Keys page, QR Code Management (regenerate), System Administration
  (backups, maintenance mode with real enforcement, API keys), Credential history and Tracking pipelines, two-way Support
  threads. (Tamper detection was built: see 16.3.) See 15.3 for what each should do.
* The frontend billing types still contain annual fields; the owner decided billing is **monthly only**. Remove them when billing
  is next touched.

**Ideas for later: premium features (owner liked the first; none built yet)**

1. **Issue-and-send, finished** (owner's favourite): holders already get an email with the verify link and the student-portal link
   when a document is issued, durably (see 16.3). To finish it: a "Send to holders" summary on the Download step (who will be
   emailed, who has no email on the register), a resend button per document, and a personal one-click link that signs the holder in
   to their own document without typing the emailed code (short-lived, single-use). Never attach the PDF to a bulk email.
2. **Employer verification pack**: one link that verifies several documents of one candidate together, with a printable proof page.
3. **Alerts on odd verification patterns**: the same document checked from many places in a short time, or many failed checks
   for one institution, shown on the institution's overview and to the super admin.
4. **A public trust page per institution**: accreditation, signing-key fingerprint, recent revocations, how many documents issued.
5. **Expiry and renewal reminders**: email the holder and the institution before a licence or short course ends; a one-click
   "renew" that issues a replacement and marks the old one superseded.
6. **A validity column in the CSV import**, and a default validity per document type (for example licences 2 years, degrees never).
7. **Top-up packs** (see "Deliberately NOT done"), once the owner confirms price and the rule.
8. **Instant payment confirmation** through a mobile-money API, so a payment is confirmed without a person and a top-up or
   upgrade takes effect at once.
9. **Holder wallet extras**: add-to-phone, share a verified link for a limited time, and a QR the holder can show at an interview.
10. **Batch undo window**: a short period after "Generate" in which an administrator can revoke the whole batch in one step.

**Suggested next steps (in this order)**

1. Run the new flow with a real 20-file batch on the real backend (the browser tests mock the API).
2. Run `scripts/report_blank_documents.py` on the real data.
3. Decide the top-up rule and the usage period, then build them with tests.
4. Signing & Keys (read-only key page), then QR management; later a scheduled tamper check with an email when it finds something.
5. Remove the annual billing fields; add read tracking for announcements.
