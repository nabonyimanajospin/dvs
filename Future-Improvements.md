# DVS — Future Improvements
### Planned Enhancements Beyond Current Prototype
**Project:** Digital Verification System (DVS)
**Status:** Living document — updated as the system evolves

---

## Overview

This document describes all planned improvements to DVS beyond the current working prototype.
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

## PHASE A — Structural Foundation (Most Important, Do First)

These are architectural changes. They do not break anything existing.
Existing documents keep working. New features build on top.

---

### A1. Student Model — Separate Entity

**Current problem:**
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

| # | Improvement | Phase | Priority | Complexity |
|---|-------------|-------|----------|------------|
| A1 | Student model | A | Critical | Medium |
| A2 | Academic records (courses + grades) | A | High | Medium |
| A3 | Document modification tracking | A | High | Low |
| A4 | Supporting documents on verification page | A | Critical | Low |
| B1 | Richer verification result page | B | Critical | Low |
| B2 | Expiry date UI on registration | B | High | Low |
| C1 | Student registration by institution | C | High | Medium |
| C2 | Academic records management | C | High | Medium |
| C3 | Document registration linked to student | C | High | Low |
| D1 | Landing page trust signals + marquee | D | High | Low |
| D2 | Public institution directory | D | High | Very Low |
| E1 | PDF diagonal watermark | E | High | Very Low |
| E2 | Document holder photo | E | High | Low |
| E3 | Two-person document approval | E | High | Medium |
| E4 | File hash verification endpoint | E | High | Low |
| F1 | Email: registration received | F | High | Very Low |
| F2 | Email: registration rejected | F | High | Low |
| F3 | Email: document revoked to holder | F | High | Low |
| F4 | Email: document disputed to institution | F | Medium | Very Low |
| F5 | Email: new user welcome + password link | F | Medium | Medium |
| G1 | Student / document holder portal | G | High | High |
| H1 | Monetization structure + payments | H | High | High |
| H2 | Third-party API + webhooks | H | High | Medium |
| H3 | Analytics dashboard with charts | H | Medium | Medium |
| H4 | SMS / offline verification | H | Medium | Medium |
| I1 | Government integration (NIDA, REB) | I | High | Very High |
| I2 | Blockchain anchoring | I | Medium | Medium |
| I3 | AI integration | I | Low | High |
| I4 | Mobile application | I | Medium | High |
| I5 | Multi-region deployment | I | Low | High |
| I6 | Professional penetration testing | I | High | High |

---

## Architecture Principles — Never Violate These

These principles must be respected in every improvement:

**1. Verification stays simple for the end user**
The verifier enters one ID or scans one QR code and gets an immediate, clear result.
No accounts. No forms. No waiting. The complexity lives in the backend.

**2. Multi-tenant isolation**
Every record belongs to an institution ID. AUCA data never mixes with ULK data.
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

*This document is maintained by the DVS project team and updated as the system evolves.*
