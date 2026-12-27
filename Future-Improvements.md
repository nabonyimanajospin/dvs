# DVS — Future Improvements
### Planned Enhancements Beyond Current Prototype
**Correct project name:** Digital Document Verification System (DDVS)
**Project:** Digital Document Verification System (DDVS)
**Status:** Living document — updated as the system evolves  
**Current status:** see [docs/STATUS.md](./docs/STATUS.md) for what is proven and what is next.

---

## Overview

This document describes all planned improvements to DDVS beyond the current working prototype.
Items are organized by phase — from what should be done soonest to what comes later.
Every improvement listed here is additive — nothing currently working will be broken.

The goal of every improvement is the same: keep the system simple for users while making it
more secure, more trustworthy, more useful, and eventually profitable.

The system currently answers ONE question when someone verifies a document:

> "Is this document real?"

The target is to answer THREE questions:

> 1. Is this document real?
> 2. Who is the person it belongs to?
> 3. What is the evidence — show me the actual records?

That is the direction of all improvements below.

---

## Current Status Update (August 2026)

### Shipped since July 2026

- Institution **logo file upload** (`POST /institutions/settings/logo`, `/assets/logos/`)
- **3-step document registration wizard** (holder → details → PDF & confirm)
- **Role-based dashboard sidebar** + mobile nav (`lib/permissions.ts`)
- **Onboarding checklist** for new institution admins
- **Super-admin layout** (`AdminAuthProvider`) + URL-synced admin tabs (`?tab=`)
- **BrandLogo** component — platform mark via `public/brand/ddvs-logo.png`
- Verification hardening: stamped PDF hash only for VERIFIED; required PDF on issue
- Frontend: permissions matrix, Zod on key forms, admin overview split, service wrappers
- Windows scripts: `start-all`, `restart-frontend`, `setup-db`, `DATABASE.md`

### Previously implemented (July 2026 and earlier)

- Student profile and document linking for institutions
- Academic records management for students and transcripts
- Document modification tracking and audit visibility
- Institution capability settings and evidence-type flexibility
- Email notifications (registration, rejection, revocation, disputes, welcome)
- Student portal (OTP + cookie session)
- Maker-checker approval flow for registrar/admin documents
- Docker health checks and auto-migration on startup
- httpOnly cookies, CSRF, security headers, audit chain verify, CSV export
- Dynamic in-memory QR generation; verification PINs

### Immediate priorities (checked 2026-12-27)

What blocks a launch needs the owner, not more code: see [docs/OWNER-ACTIONS.md](docs/OWNER-ACTIONS.md). Of the code, these are still open:

1. **Clean-up of old personal data**, after the periods are decided ([docs/DATA-RETENTION.md](docs/DATA-RETENTION.md))
2. **One source of truth for billing** ([docs/BILLING-SOURCE-OF-TRUTH.md](docs/BILLING-SOURCE-OF-TRUTH.md))
3. **A key vault for signing keys (J2)** before many institutions depend on DDVS. AWS KMS is supported by the code but was never used for real
4. **French and Kinyarwanda** for the staff and administrator pages
5. **CAPTCHA** on public code requests, only if abuse is seen; requests are already limited per address and per email

See phased backlog below for detail. Items marked ✅ in tables below may still describe future polish — check the codebase or README for ground truth.

---

---

## PHASE A — Structural Foundation

> Most Phase A items below are **already implemented**. Sections marked ✅ DONE are kept for context. For the live backlog, use **Immediate priorities (next)** above and later phases.

---

### A1. Student Model — Separate Entity ✅ **DONE**

> **Status (2026):** Implemented. See `students` table, `/dashboard/students`, linking on document registration.

**Original problem (resolved):**
A document currently has `holder_name` as a plain text field. There is no Student model.
This means:
- Multiple documents cannot be linked to the same person
- A student cannot see all their own documents
- The verification page cannot show student ID, program, or department
- There is no way to build academic records on top

**What to build:**

New database table: `students`

Fields:
- `id` — internal UUID
- `institution_id` — which institution this student belongs to
- `student_number` — the institution's own student ID (e.g. 22001234)
- `full_name`
- `national_id` — optional, for future government integration
- `date_of_birth` — optional
- `email` — optional, for future notifications
- `phone` — optional, for future SMS verification
- `program` — e.g. BSc Information Technology
- `department` — e.g. School of Computing
- `level` — e.g. Undergraduate, Postgraduate
- `enrollment_year`
- `graduation_year` — optional
- `created_at`
- `created_by` — which user registered this student

**Link to documents:**
Add optional `student_id` foreign key to the `documents` table.
Existing documents keep `holder_name` and work as before.
New documents can be linked to a student record for richer verification.

**Priority:** Critical
**Complexity:** Medium
**Breaking changes:** None — purely additive

---

### A2. Academic Records — Courses and Grades

**Current problem:**
The system that challenged DVS showed transcript with courses and grades after verification.
DVS has no Course or Grade model. This is the "evidence layer" that makes verification
genuinely useful to employers.

**What to build:**

New table: `academic_records`
- `id`
- `student_id`
- `institution_id`
- `course_code` — e.g. CS301
- `course_name` — e.g. Database Systems
- `credits`
- `grade` — e.g. A, B+, C
- `score` — optional numeric score
- `semester`
- `academic_year`
- `created_by`
- `created_at`

**On verification page:**
When a document is linked to a student who has academic records, show a collapsible
"Academic Records" section below the verification result:

```
Course              Grade
Database Systems    A
Networking          B+
Software Eng.       A
AI Fundamentals     A
```

**Priority:** High
**Complexity:** Medium
**Breaking changes:** None

---

### A3. Document Modification Tracking

**Current problem:**
The audit log records all actions but the verification page does not show
"Created by Registrar A on date X, never modified."
This is the corruption visibility feature. If a registrar changes a grade,
it should be visible to anyone who verifies the document.

**What to add:**
- `last_modified_by` — UUID of user who last modified the document
- `last_modified_at` — timestamp of last modification
- `modification_reason` — optional text explaining why it was modified

**On verification page:**
Show a small section:
```
Record History
Created:    15 Jan 2026 by Registrar
Modified:   Never
```
or if modified:
```
Record History
Created:    15 Jan 2026 by Registrar A
Modified:   20 Jan 2026 by Registrar B
```

This makes corruption visible without exposing internal user details.

**Priority:** High
**Complexity:** Low
**Breaking changes:** None

---

### A4. Supporting Documents Display on Verification Page

**Current problem:**
When a verifier scans a QR code, they see VERIFIED but cannot view the actual
certificate PDF or transcript PDF. The files are stored in the system but not
shown publicly on the verification page.

**What to add:**
On the public verification result page, when a document has a stamped PDF:
- Show a "View Official Certificate" button that opens the PDF
- If the student has a transcript PDF linked, show "View Official Transcript"

The employer is not trusting the student's copy.
They are viewing the institution's official copy stored in DVS.
This is the most powerful trust signal possible.

**Priority:** Critical
**Complexity:** Low — files are already stored, just need to be shown

---

## PHASE B — Verification Page Upgrade

---

### B1. Richer Verification Result

**Current verification result shows:**
- Holder name
- Document type
- Issue year
- Grade/class
- Institution name and code

**Target verification result:**

```
VERIFIED

Institution:     AUCA — Adventist University of Central Africa
Student:         John Doe
Student ID:      22001234
Program:         BSc Information Technology
Department:      School of Computing
Document:        Bachelor Degree
Issue Year:      2026
Grade/Class:     First Class Honours
Status:          VALID
Signature:       Cryptographically verified

Record History:
Created:         15 Jan 2026
Modified:        Never

Supporting Documents:
[View Official Certificate PDF]
[View Official Transcript PDF]

Academic Records:
Course              Grade
Database Systems    A
Networking          B+
Software Eng.       A
```

**Priority:** Critical
**Complexity:** Low — mostly frontend changes once A1 and A2 are done

---

### B2. Expiry Date UI on Document Registration

**Current status:**
The `expires_at` field exists in the database model but there is no UI to set it.

**What to add:**
On the document registration form, after the Issue Year field, add an expiry option:
- Never expires (default)
- Expires on a specific date (date picker)
- Expires after a duration (1 year, 2 years, 5 years from issue date)

Some documents never expire (degrees). Some do (first aid certificates, licenses).
The institution chooses. The verifier sees the expiry date clearly.

**Priority:** High
**Complexity:** Low

---

## PHASE C — Institution Dashboard Upgrade

---

### C1. Student Registration by Institution

**What to build:**
A new section in the institution dashboard: "Students"
- Register a new student (name, student number, program, department)
- View all registered students
- Search students by name or student number
- Link existing documents to a student

**Priority:** High
**Complexity:** Medium

---

### C2. Academic Records Management

**What to build:**
For each registered student, the institution can:
- Add courses and grades
- Upload a transcript PDF
- Edit records (with modification tracking — see A3)
- View full academic history

**Priority:** High
**Complexity:** Medium

---

### C3. Document Registration Linked to Student

**What to build:**
When registering a document, the institution can:
- Search for an existing student by name or student number
- Link the document to that student
- The document then inherits the student's program, department, and academic records

Existing document registration without a student link continues to work as before.

**Priority:** High
**Complexity:** Low once C1 is done

---

### C4. Bulk Import Failed Rows CSV Export

**What it is:**
When bulk student or document registration via CSV contains rows that fail validation (e.g. invalid emails, duplicate student numbers, formatting errors), allow registrars to download a "Failed Rows CSV". This CSV includes only the failed records along with an added column detailing the exact validation error per row, making it easy to fix and re-upload.

**Priority:** Medium
**Complexity:** Low

---

## PHASE D — Landing Page and Public Trust

---

### D1. Landing Page Trust Signals

**Current problem:**
The home page says "Verify Any Certificate in Seconds" but does not explain
WHY DVS is more trustworthy than a simple QR link. It does not show how many
documents are verified, how many institutions are trusted, or what makes DVS different.

**What to add:**
- Live stats: "X documents verified", "Y institutions trusted", "Z verifications today"
- A scrolling marquee showing trusted institution names
- A "Why DVS is different" section: cryptographic signing, tamper detection, admin-verified institutions
- A stronger hero message communicating security and trust
- A "For Institutions" section explaining the value proposition

**Featured institutions on landing page:**
Add a `is_featured` boolean field to the Institution model.
Super admin marks institutions as featured.
Featured institutions appear in the marquee on the landing page.

**Priority:** High
**Complexity:** Low

---

### D2. Public Institution Directory

**What it is:**
A public page at `/institutions` listing all approved institutions on DVS.

**Priority:** High
**Complexity:** Very Low

---

## PHASE E — Security and Anti-Fraud Additions

---

### E1. PDF Diagonal Watermark

**What it is:**
A diagonal "DVS VERIFIED" watermark across the full page of the stamped PDF,
very light so it does not obscure content but is clearly visible.
Someone cannot remove it without visibly damaging the document.

**Status:** Partially implemented in pdf_embed.py — needs testing

**Priority:** High
**Complexity:** Very Low

---

### E2. Document Holder Photo

**What it is:**
When registering a document, the institution optionally uploads a photo of the
document holder. When an employer verifies the document, they see the photo.

Closes the identity loophole — someone could present a real certificate that
belongs to someone else.

**Priority:** High
**Complexity:** Low

---

### E3. Two-Person Document Approval

**What it is:**
When a registrar submits a document, it enters `pending` status.
The institution admin must separately approve it before it becomes active.
One person registers, a different person approves.

Prevents a single corrupt employee from registering fake documents alone.

**Priority:** High
**Complexity:** Medium

---

### E4. File Hash Verification Endpoint

**Current status:**
SHA-256 hash of every uploaded PDF is stored in the database.
But there is no endpoint where a verifier can upload a PDF and check if it
matches the registered original.

**What to add:**
`POST /verification/verify-file` — upload a PDF, system checks its hash
against all registered documents. If it matches, returns the document details.
If not, flags it as potentially altered.

**Priority:** High
**Complexity:** Low

---

### E5. Institution Type System (Flexibility for All Institution Types)

**Current problem:**
The system assumes every institution is a university with students, courses, and grades.
Conference organizers, driving schools, professional bodies, and government offices
cannot use the system naturally.

**What to build:**

On Institution model — 7 new nullable columns:
- `has_students: bool = True` — does institution register participants by ID?
- `has_courses: bool = True` — does institution track courses/modules?
- `has_grades: bool = True` — does institution assign grades/scores?
- `holder_label: str = "Student"` — free text label shown everywhere in UI (Student, Participant, Attendee, Member, Trainee, Candidate, Fellow)
- `default_evidence_type: str = "full_transcript"` — institution's default evidence type
- `logo_url: str | None` — institution logo shown on verification page
- `website: str | None` — institution website shown on verification page
- `allow_public_pdf: bool = True` — controls whether the stamped PDF is accessible on public verification

Boolean validation rule:
- If has_students=False → force has_courses=False and has_grades=False
- If has_courses=False → force has_grades=False

On Document model — 2 new nullable columns:
- `evidence_type: str = "full_transcript"` — controlled Enum, 7 values
- `document_metadata: JSON = {}` — flexible key-value store for evidence-specific fields

**Evidence Type Enum — 7 values:**
- `full_transcript` — University degree, diploma (student + courses + grades)
- `training_record` — Driving school, cooking academy (participant + modules, no grades)
- `completion` — Short course, bootcamp (participant + completion date + duration)
- `attendance` — Conference, workshop (attendee + event name + date)
- `membership` — Professional body (member + validity dates)
- `clearance` — Government, HR (holder + issue/expiry dates)
- `none` — Simple certificate (holder name + document type only)

**Metadata schema validation:**
Each evidence type has a defined schema of required and optional keys.
The system rejects documents where required metadata keys are missing.
Date fields in metadata must be ISO 8601 format (YYYY-MM-DD) — enforced on save.
Unknown keys are rejected to prevent silent typos.

**document_metadata hash in Ed25519 signature:**
The canonical SHA-256 hash of document_metadata is included in the signature payload.
Metadata tampering breaks the signature exactly like field tampering does.

**Smart defaults:**
When registrar opens document registration, evidence_type is pre-selected from institution's
default_evidence_type. Registrar can override per document.

**Verification page — dynamic per evidence type:**
Only relevant sections shown. No empty sections.
Confidence indicators shown: Institution Verified, Digital Signature Valid, Document Active,
PDF Available, Academic Records on File.
Membership and clearance status auto-calculated (ACTIVE/EXPIRED) from metadata dates.
Institution logo and website shown if provided.

**Institution setup wizard (frontend):**
One-time guided setup flow shown after terms agreement.
Sets holder_label, booleans, default_evidence_type, logo, website.
Skippable, re-accessible from Settings.

**Rwanda coverage:**
- University (AUCA, ULK, UR) → full_transcript
- Driving school → training_record
- Language school → training_record
- Conference organizer → attendance
- Professional body (ICPAR, EAR) → membership
- Government office (RDB, RRA) → clearance
- NGO → completion
- Bootcamp → training_record

**Priority:** High
**Complexity:** Medium
**Breaking changes:** None — all existing data defaults to university behavior

**Status:** ⬜ Pending — NEXT TO BUILD

---

### E8. Airtight Date/Year Validations on Input Fields

**What it is:**
Ensure that date and year inputs across all pages and forms (such as document issue year, student birth date, student enrollment year, event dates, etc.) are strictly bounded. E.g., birth dates and document issue years cannot be set in the future. Prevent inconsistent dates from slipping through the UI/forms.

**Priority:** High
**Complexity:** Low

---

## PHASE F — Email Notifications (All Missing)

---

### F1. Email: Registration Request Received
**Trigger:** Institution submits registration form
**Recipient:** Institution's official email
**Complexity:** Very Low

### F2. Email: Registration Request Rejected
**Trigger:** Super admin rejects an institution
**Recipient:** Institution's official email
**Note:** Requires adding a Reject action in admin panel
**Complexity:** Low

### F3. Email: Document Revoked — Holder Notification
**Trigger:** Institution revokes a document
**Recipient:** Document holder's personal email (optional field on registration)
**Complexity:** Low

### F4. Email: Document Disputed — Institution Notification
**Trigger:** Public user disputes a revoked document
**Recipient:** Institution's official email
**Complexity:** Very Low

### F5. Email: New User Welcome + Password Setup Link
**Trigger:** Institution admin creates a new user
**Recipient:** The new user's email
**Complexity:** Medium

---

## PHASE G — Student Portal (Major Feature)

---

### G1. Student / Document Holder Portal

**What it is:**
A separate login for document holders using their student email or national ID.
A personal dashboard showing all documents issued to them across all institutions.
Ability to share a verification link directly to an employer.
Ability to download their verified documents.
Notification when a document is revoked or disputed.

**Why it matters:**
Makes the system 10x more useful. The document holder becomes an active participant,
not just a passive subject. An employer can receive a verification link directly
from the student — no need to ask the institution.

**Priority:** High
**Complexity:** High

---

## PHASE H — Growth and Monetization

---

### H1. Monetization Structure

**Suggested future design for payments and subscriptions**

The cleanest approach is to treat DDVS as a multi-tenant SaaS platform where each institution is a customer account with a subscription plan and monthly usage limits.

**Recommended model:**
- Each institution gets a `subscription_plan` field
- Each institution has a monthly usage counter for registered documents and verifications
- A billing record is created for every successful payment
- The platform blocks or warns when an institution exceeds plan limits

**Suggested database design:**

1. `plans`
   - `id`
   - `name` (free, starter, professional, enterprise)
   - `price_amount`
   - `currency`
   - `max_documents_per_month`
   - `max_verifications_per_month`
   - `supports_api`
   - `supports_analytics`
   - `is_active`

2. `subscriptions`
   - `id`
   - `institution_id`
   - `plan_id`
   - `status` (trial, active, past_due, cancelled, expired)
   - `started_at`
   - `expires_at`
   - `auto_renew`
   - `current_period_start`
   - `current_period_end`

3. `usage_counters`
   - `institution_id`
   - `month`
   - `documents_created`
   - `verifications_performed`
   - `updated_at`

4. `payments`
   - `id`
   - `institution_id`
   - `subscription_id`
   - `provider` (flutterwave, mtn, airtel, manual)
   - `provider_reference`
   - `amount`
   - `currency`
   - `status` (pending, success, failed, refunded)
   - `paid_at`

**Suggested rollout plan:**
- Phase 1: manual billing and admin approval for pilot institutions
- Phase 2: add subscription plan selection in the admin dashboard
- Phase 3: integrate payment gateway for mobile money or card payments
- Phase 4: add automated meter-based limit enforcement and alerts

**Suggested business logic:**
- Free plan: up to 50 documents/month
- Starter: 500 documents/month
- Professional: unlimited documents + analytics + API
- Enterprise: custom onboarding and support

**Suggested UI flow:**
- Institution admin opens Billing page
- Chooses a plan
- Sees price and limits
- Pays through provider
- System confirms and activates subscription

**Suggested caution:**
Do not build the full payment stack first. Start with a simple version:
- plan selection
- monthly usage tracking
- admin-approved upgrades
- payment reference storage

That is enough for a realistic pilot and much easier to implement safely.

**Priority:** High
**Complexity:** High

---

### H2. Third-Party API with API Key Authentication

**Current status:** Free for all institutions (correct for pilot phase)

**Planned model:**

| Tier | Price | Limits |
|------|-------|--------|
| Free | RWF 0 | Up to 50 documents/month |
| Starter | RWF 15,000/month | Up to 500 documents/month |
| Professional | RWF 50,000/month | Unlimited, analytics, API access |
| Enterprise | Custom | Government integration, dedicated support |

**What needs to be built:**
- Subscription model in database
- Usage tracking per institution per month
- Soft limit enforcement
- Payment integration (MTN Mobile Money, Airtel Money, Flutterwave)
- Billing dashboard
- Invoice generation

**Complexity:** High

---

### H2. Third-Party API with API Key Authentication

**What it is:**
A public REST API that companies can use to verify documents programmatically.
A job platform integrates DVS — when a candidate uploads their certificate,
the platform automatically calls the DVS API and shows a "DVS Verified" badge.

**What to build:**
- API key generation and management
- Rate-limited public verification endpoint with API key auth
- OpenAPI documentation for developers
- Webhook support for institutions

**Complexity:** Medium

---

### H3. Analytics Dashboard with Charts

**What it is:**
Visual charts showing verifications over time, most verified documents,
verification outcomes, geographic distribution.

**For institutions:** Their own document verification trends
**For super admin:** Platform-wide trends

**Complexity:** Medium

---

### H4. SMS / Offline Verification

**What it is:**
An employer with no internet sends an SMS with the Document ID to a DVS number.
The system replies with the verification result via SMS.
Important for Rwanda where internet is not always available in rural areas.

**Integration:** Africa's Talking SMS gateway (has Rwanda coverage)

**Complexity:** Medium

---

## PHASE I — Long-Term Vision

---

### I1. Government Integration

Integration with Rwanda government systems:
- NIDA for identity verification of document holders
- REB for automatic cross-checking of academic credentials
- MIFOTRA for employment certificate verification

This is the ultimate differentiator. If DVS becomes the official verification
layer for government-issued documents, it becomes irreplaceable.

**Complexity:** Very High (requires government partnerships)

---

### I2. Blockchain Anchoring

Periodically anchor the DVS audit log chain hash to a public blockchain.
Creates an immutable external proof that the audit log has not been tampered with.

The foundation is already prepared — every document has a SHA-256 hash stored.
Adding blockchain anchoring later requires no redesign.

**Complexity:** Medium

---

### I3. AI Integration (Future Only)

Do not build now. The foundation is prepared.

Future AI can:
- Extract text from uploaded PDFs automatically
- Detect duplicate or suspicious registrations
- Flag unusual verification patterns

The service layer architecture already supports adding this without redesign.

**Complexity:** High

---

### I4. Mobile Application

A mobile app for:
- Institutions to register documents on the go
- Students to view and share their documents
- Employers to scan QR codes with a dedicated app

**Complexity:** High

---

### I5. Multi-Region Deployment

Deploying across multiple server regions with automated failover.
Needed when traffic grows to national scale.

**Complexity:** High

---

### I6. Professional Penetration Testing

Hiring an independent cybersecurity firm to attempt to break into DVS.
An external audit report proves the platform is bank-grade secure.
Required before national rollout.

**Complexity:** High (requires budget)

---

## Full Summary Table

| # | Improvement | Phase | Priority | Complexity | Status |
|---|-------------|-------|----------|------------|--------|
| A1 | Student model | A | Critical | Medium | ✅ Done |
| A2 | Academic records (courses + grades) | A | High | Medium | ✅ Done |
| A3 | Document modification tracking | A | High | Low | ✅ Done |
| A4 | Supporting documents on verification page | A | Critical | Low | ✅ Done |
| B1 | Richer verification result page | B | Critical | Low | ✅ Done |
| B2 | Expiry date UI on registration | B | High | Low | ✅ Done |
| C1 | Student registration by institution | C | High | Medium | ✅ Done |
| C2 | Academic records management | C | High | Medium | ✅ Done |
| C3 | Document registration linked to student | C | High | Low | ✅ Done |
| C4 | Bulk import failed rows CSV export | C | Medium | Low | ✅ Done |
| D1 | Landing page trust signals + marquee | D | High | Low | ✅ Done (landing live; polish ongoing) |
| D2 | Public institution directory | D | High | Very Low | ✅ Done (`/institutions`) |
| E1 | PDF diagonal watermark | E | High | Very Low | ✅ Done |
| E2 | Document holder photo | E | High | Low | ⛔ Decided against for now (privacy) |
| E3 | Two-person document approval | E | High | Medium | ✅ Done |
| E4 | File hash verification endpoint (upload PDF to check) | E | High | Low | ✅ Done |
| E5 | Institution type system (flexibility for all institution types) | E | High | Medium | ✅ Done |
| E6 | Institution branding (logo, website, allow_public_pdf) | E | High | Low | ✅ Done |
| E7 | Verification confidence indicators | E | High | Low | ✅ Done |
| E8 | Airtight date/year input validation across all pages | E | High | Low | ✅ Mostly done (create/edit/bulk share schema; spot-check remaining forms) |
| F1 | Email: registration received | F | High | Very Low | ✅ Done |
| F2 | Email: registration rejected | F | High | Low | ✅ Done |
| F3 | Email: document revoked to holder | F | High | Low | ✅ Done |
| F4 | Email: document disputed to institution | F | Medium | Very Low | ✅ Done |
| F5 | Email: new user welcome + password link | F | Medium | Medium | ✅ Done |
| G1 | Student / document holder portal | G | High | High | ✅ Done |
| H1 | Monetization structure + payments | H | High | High | ✅ Built (monthly plans, MoMo and bank confirmed by hand); charging is switched off |
| H2 | Third-party API + webhooks | H | High | Medium | ✅ Done for checking documents (access keys with their own limit, `/verification`); outgoing webhooks to institutions are not built |
| H3 | Analytics dashboard with charts | H | Medium | Medium | ✅ Done (reports, institution and platform overview) |
| H4 | SMS / offline verification | H | Medium | Medium | ⬜ Pending |
| I1 | Government integration (NIDA, REB) | I | High | Very High | ⬜ Pending |
| I2 | Blockchain anchoring | I | Medium | Medium | ⬜ Pending |
| I3 | AI integration | I | Low | High | ⬜ Pending |
| I4 | Mobile application | I | Medium | High | ⬜ Pending |
| I5 | Multi-region deployment | I | Low | High | ⬜ Pending |
| I6 | Professional penetration testing | I | High | High | ⬜ Pending |
| J1 | Scheduled audit chain verification job | J | High | Low | ✅ Done (daily at 02:00 UTC, with an outside fingerprint and an alert) |
| J2 | Key vault / HSM for signing keys | J | High | High | 🟡 Partial (AWS KMS option in the code; never used for real) |
| J3 | Transcript + certificate consistency soft warning | J | Medium | Low | ⬜ Pending |
| J4 | Admin alert dashboard (failed logins, tampered docs today) | J | High | Low | ✅ Done (platform overview, watchdog and alerts) |
| J5 | JWT in httpOnly cookies (replace localStorage) | J | High | Medium | ✅ Done |
| J6 | Confirmation dialog component (replace inline confirm panels) | J | Medium | Low | ✅ Done |
| J7 | GitHub Actions CI/CD pipeline | J | Medium | Medium | ✅ Done (`.github/workflows/ci.yml`) |
| J8 | Docker health checks and auto-migration on startup | J | Medium | Low | ✅ Done |
| J9 | Nginx rate limiting and gzip at proxy level | J | Medium | Low | ✅ Done |
| J10 | SMTP connection diagnostics UI | J | Medium | Low | ✅ Done (System & health, "Send me a test email") |
| J11 | Audit chain integrity verification badge on dashboard | J | High | Low | 🟡 Partial (check in the admin audit log; no badge) |

---

---

## PHASE J — Security Hardening and Infrastructure (From Audit)

These items were identified during security audits. **The table above holds the current status**; the texts below describe the original idea and may speak of the time before it was built.

---

### J1. Scheduled Audit Chain Verification Job

**Current status:**
The `/admin/audit-logs/verify-chain` endpoint exists and works.
But nobody calls it automatically. A chain break could go unnoticed for days.

**What to add:**
A scheduled background job (runs daily) that calls the chain verification logic
and sends an email alert to the super admin if the chain is broken.

**Priority:** High
**Complexity:** Low

---

### J2. Key Vault / HSM for Signing Keys

**Current situation:**
Institution private keys are stored encrypted in the database.
A database administrator with access to the DB and the encryption password
could theoretically modify a record and recompute the signature.

**Long-term solution:**
Move private keys to a dedicated key vault (HashiCorp Vault, AWS KMS, or similar).
The signing service already abstracts key loading into one function —
replacing the backend requires changing only that function.

**For presentation answer:**
"The long-term solution is an HSM or key vault. The foundation is ready.
Blockchain anchoring adds external proof. This is documented as a known limitation
for the current scope."

**Priority:** High (enterprise scale)
**Complexity:** High

---

### J3. Transcript and Certificate Consistency Soft Warning

**What it is:**
If a document's department field differs from the linked student's department,
show a soft warning on the verification page.
Not a hard block — institutions may have valid reasons.
Just a visible note: "Note: document department differs from student program."

**Priority:** Medium
**Complexity:** Low

---

### J4. Admin Alert Dashboard

**What it is:**
A section in the super admin panel showing today's security events:
- Failed login attempts count
- Tampered documents detected today
- Rate limit hits from same IP
- Audit chain status (last verified)

**Priority:** High
**Complexity:** Low

---

### J5. JWT Tokens in httpOnly Cookies

**Current situation:**
JWT access and refresh tokens are stored in localStorage.
This exposes them to XSS attacks in theory.

**What to change:**
Move tokens to httpOnly cookies so JavaScript cannot read them.
Requires backend to set cookie headers and frontend to stop reading from localStorage.

**Priority:** High
**Complexity:** Medium

---

### J6. Confirmation Dialog Component

**Current situation:**
Some destructive actions (suspend institution, delete institution) use inline
confirmation panels inside table rows. These work but look unprofessional.

**What to add:**
A reusable modal confirmation dialog component used for all destructive actions.

**Priority:** Medium
**Complexity:** Low

---

### J7. GitHub Actions CI/CD Pipeline

**What to build:**
- Run all tests automatically on every push to main
- Build Docker images on successful test
- Check for accidentally committed secrets

**Priority:** Medium
**Complexity:** Medium

---

### J8. Docker Health Checks and Auto-Migration on Startup

**What to add:**
- Docker Compose health checks so containers wait for database before starting
- Automatic `alembic upgrade head` on backend container startup

**Priority:** Medium
**Complexity:** Low

---

### J9. Nginx Rate Limiting and Gzip at Proxy Level

**What to add:**
- Rate limiting at the Nginx level (before requests reach FastAPI)
- Gzip compression for static assets
- Cache headers for QR code images

**Priority:** Medium
**Complexity:** Low

---

### J10. SMTP Connection Diagnostics UI

**What it is:**
Add a "Test SMTP Settings" button in the institution setting page and the super admin panel. This lets administrators send a test email to verify that their configured SMTP server settings are fully working, preventing silent OTP email delivery failures.

**Priority:** Medium
**Complexity:** Low

---

### J11. Audit Chain Integrity Verification Badge on Dashboard

**What it is:**
Add a simple status badge or button on the Admin and Institution dashboard labeled "Verify Audit Log Integrity" or "System Log Status". When loaded or clicked, it calls the backend `/audit-logs/verify` endpoint to run a check of the cryptographic chain hash. It displays a reassuring green badge if logs are verified and untampered, and alerts the admin in red if any tamper was detected.

**Priority:** High
**Complexity:** Low

---

## PHASE K — Version 2 Features (Do Not Build Now)

These are confirmed good ideas, saved for after Version 1 is stable and deployed.

---

### K1. Custom Document Templates

Institutions design their own form layouts and required fields.
No code changes needed when a new document type appears.
Each template defines fields, evidence, and verification layout.

**Priority:** High (Version 2)
**Complexity:** High

---

### K2. Institution Capabilities JSON (Replacing Booleans)

Replace `has_students`, `has_courses`, `has_grades` with a single JSON capabilities object.
Allows adding `has_memberships`, `has_events`, `has_licenses` without new columns.

**Priority:** Medium (Version 2)
**Complexity:** Low

---

### K3. Supporting Documents (Multiple PDFs Per Document)

Allow institutions to attach multiple files to one document record:
Attendance sheet, assessment report, recommendation letter, completion letter.
Verification page shows "Supporting Evidence (3 files)".

**Priority:** High (Version 2)
**Complexity:** Medium

---

### K4. Document Versioning

When an institution corrects an error in a document, instead of deleting,
they create a new version. Verification page shows current version and notes previous versions.

**Priority:** Medium (Version 2)
**Complexity:** Medium

---

### K5. Verification History Statistics Per Document

Institutions see: "This certificate has been verified 53 times."
Verification logs already exist — this is a dashboard aggregation feature.

**Priority:** Medium (Version 2)
**Complexity:** Low

---

## PHASE L — Privacy, Anti-Abuse & Scaling Challenges (Added June 2026)

These security, privacy, and architectural challenges were identified during design reviews to ensure DDVS remains secure, compliant, and scale-resilient.

---

### L1. Stateless Proof Access Tokens (Cryptographic Tokens)

**Current Problem:**
Upon verification of a valid OTP, the backend generates a random `proof_access_token` and caches it in Redis/Memory keyed by the `public_document_id` (e.g. `dvs:proof-token:{public_document_id}`). If two verifiers are checking the same student's document at the same time, Verifier B's request will overwrite Verifier A's token. When Verifier A clicks "View PDF", the download will fail (403) because their token was invalidated.

**What to build:**
Generate stateless, self-contained, cryptographically signed access tokens (similar to a JWT or an HMAC-signed token).
- The token payload should contain: `public_document_id`, `expiration_timestamp`, and a random salt.
- The backend signs this payload using the application's secret key.
- The `/pdf` endpoint verifies the cryptographic signature and expiration on-the-fly, removing database queries and token collisions.

**Priority:** High
**Complexity:** Low

---

### L2. Recipient Email-Based OTP Rate Limiting (Implemented)

**Current Problem:**
Rate limiting OTP requests solely by client IP + Document ID allows an attacker to script requests across multiple IP addresses or documents, spamming OTP codes to thousands of different students. This disrupts students, compromises trust, and raises email service provider fees.

**What was built:**
An additional rate-limiting layer keyed on `email:{otp_email}` was added. If an email address receives more than 3 OTP requests within the OTP TTL window (15 minutes), subsequent requests are blocked with a `429 Too Many Requests` error, preventing mass mail flooding.
- *Recommended Next Step:* Integrate CAPTCHA (e.g., Cloudflare Turnstile or Google reCAPTCHA) on the frontend verification page before allowing any OTP requests.

**Priority:** Critical
**Complexity:** Completed (Backend) / Low (Frontend CAPTCHA)

---

### L3. Masking Holder Identity on Public Lookup (Privacy Law Compliance)

**Current Problem:**
Under Rwanda’s Law N° 058/2021 relating to the Protection of Personal Data, exposing a student's full name, graduation year, and degree details publicly without explicit situational consent presents a minor compliance risk and exposes students to scraper bots.

**What to build:**
When a document is verified but locked (`details_locked: true`), the frontend and backend should mask the student's name (e.g. `J**** P***** H********`) and only reveal the issuing institution and a generic confirmation (e.g. "This document ID is registered and valid"). The full holder name, department, academic records, and PDF link are only unmasked after the verifier enters the correct OTP or PIN.

**Priority:** High
**Complexity:** Low

---

### L4. Offline Verification with Verifiable Credentials (W3C VCs)

**Current Problem:**
Verification currently requires an active database connection. If the DVS servers are offline, or if the verifier has no internet access (common in remote areas of Rwanda), verification fails. Additionally, logging every verification request allows the central platform to trace whenever a student applies for a job, raising surveillance concerns.

**What to build:**
Transition to offline-verifiable credentials:
- When an institution registers a document, compile a W3C-compliant Verifiable Credential (VC) in JSON-LD format.
- Sign this payload using the institution's private key and store it as a metadata envelope inside the QR code or as a visual watermark/PDF attachment.
- Verifiers scan the QR code and use a mobile app that decodes the payload, validates the cryptographic signature locally using the institution's public key (fetched once or pre-distributed), and displays the validity status without making a network request to DVS.

**Priority:** Medium
**Complexity:** High

---

### L5. Student-Controlled Delegation & Portals

**Current Problem:**
Relying purely on a real-time email OTP can be problematic if the student's registered email is incorrect, outdated, or if email delivery is delayed.

**What to build:**
Within the Student Portal (Phase G), give students full ownership over their credentials:
- Allow students to generate static, temporary **Shareable Access Links** or **Sharing PINs** with custom limits (e.g. "expires in 7 days or after 3 views").
- Let students view a history of who accessed their documents (IPs, dates, and status checks), providing them with transparency over their data.

**Priority:** High
**Complexity:** Medium

---

## Architecture Principles — Never Violate These

These principles must be respected in every improvement:

**1. Verification stays simple for the end user**
The verifier enters one ID or scans one QR code and gets an immediate, clear result.
No accounts. No forms. No waiting. The complexity lives in the backend.

**2. Multi-tenant isolation**
Every record belongs to an institution ID. One institution's data never mixes with another's.
This is non-negotiable.

**3. Additive only**
Every new feature is added on top of existing working features.
Nothing currently working is ever broken or removed.

**4. Foundation ready for future integrations**
Every model has a hash field. Every action has an audit log.
Blockchain, AI, and government integrations can be added later without redesign.

**5. OOP and clean separation**
Services handle business logic. Models handle data. Endpoints handle HTTP.
This separation must be maintained as the system grows.

---

*This document is maintained by the DDVS project team and updated as the system evolves.*
