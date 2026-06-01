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

---

## PHASE 1 — High Impact, Low Effort (Do These First)

---

### 1. Landing Page — Trust Signals and Better Messaging

**Current problem:**
The home page says "Verify Any Certificate in Seconds" but does not explain WHY DVS is more
trustworthy than a simple QR link. It does not show how many documents are verified, how many
institutions are trusted, or what makes DVS different from other platforms.

**What to add:**
- Live stats pulled from the backend: "X documents verified", "Y institutions trusted", "Z verifications today"
- A scrolling or animated marquee showing trusted institution names/logos
- A "Why DVS is different" section explaining: cryptographic signing, tamper detection, admin-verified institutions
- A stronger hero message that communicates security and trust, not just speed
- A "For Institutions" section explaining the value proposition clearly

**Note on institution marquee:**
Not all institutions should appear — only featured/approved ones. The super admin should be able
to mark an institution as "featured" so it appears on the landing page. This gives institutions
an incentive to join and gives the landing page credibility.

**Priority:** High
**Complexity:** Low (frontend only, one new backend field)

---

### 2. Expiry Date UI on Document Registration

**Current status:**
The `expires_at` field exists in the database model but there is no UI to set it when registering
a document. The field is completely unused from the institution's perspective.

**What to add:**
On the document registration form, after the Issue Year field, add an expiry option with three choices:
- **Never expires** (default — selected by default, no date needed)
- **Expires on a specific date** (date picker — day, month, year)
- **Expires after a duration** (e.g. 1 year, 2 years, 5 years from issue date)

When a document is verified and it has expired, the verification page already shows "EXPIRED" —
this is already built. The only missing piece is the UI to set the date.

**Also add:**
- Automatic email notification to the institution 30 days before a document expires
- Show expiry date on the verification result page when it exists

**Priority:** High
**Complexity:** Low (frontend form change + one backend field already exists)

---

### 3. PDF Watermark — Anti-Forgery Layer

**Current status:**
The stamped PDF has the QR code embedded in the top-right corner. However, someone could
print a fake document and paste the real QR code on it. The QR would verify as valid but
the paper content could be completely different.

**What to add:**
A diagonal "DVS VERIFIED" watermark across the full page of the stamped PDF, very light
(low opacity) so it does not obscure the document content but is clearly visible and
impossible to remove without visibly damaging the document.

**This has been implemented in pdf_embed.py — needs to be verified and tested.**

**Priority:** High
**Complexity:** Very Low (one addition to pdf_embed.py)

---

### 4. Document Holder Photo

**What it is:**
When registering a document, the institution optionally uploads a photo of the document holder.
When an employer verifies the document, they see the photo alongside the details.

**Why it matters:**
Closes the identity loophole. Someone could present a real certificate that belongs to someone
else. If the verifier sees a photo that does not match the person in front of them, fraud is
immediately detected without any technical knowledge.

**How to implement:**
- Add optional photo upload field to registration form
- Store photo in file storage (local or MinIO/S3)
- Display photo on verification result page

**Priority:** High
**Complexity:** Low

---

### 5. Email: Registration Request Received (Confirmation)

**Trigger:** Institution submits registration form
**Recipient:** Institution's official email
**Content:** Confirmation that the request was received and is under review
**Why it matters:** Without this, institutions have no confirmation their form worked.

**Complexity:** Very Low

---

### 6. Email: Registration Request Rejected

**Trigger:** Super admin rejects an institution's registration
**Recipient:** Institution's official email
**Content:** Rejection notice with reason and instructions to reapply or contact support
**Why it matters:** Currently rejected institutions receive nothing. They simply never hear back.

**Note:** Requires adding a "Reject" action in the admin panel (currently only approve/suspend/reactivate exist)

**Complexity:** Low

---

### 7. Email: Document Revoked — Holder Notification

**Trigger:** Institution revokes a document
**Recipient:** Document holder's personal email (optional field on registration)
**Content:** "Your document [ID] has been revoked by [Institution]. Reason: [reason]."
**Why it matters:** A person deserves to know when their document status changes.

**Requires:** Adding optional `holder_email` field to document registration form and Document model

**Complexity:** Low

---

### 8. Email: Document Disputed — Institution Notification

**Trigger:** Public user disputes a revoked document
**Recipient:** Institution's official email
**Content:** "Document [ID] has been disputed by the holder. Please review in your DVS dashboard."
**Why it matters:** Disputes are recorded but institutions are never notified.

**Complexity:** Very Low

---

### 9. Email: New User Welcome + Password Setup Link

**Trigger:** Institution admin creates a new registrar or auditor user
**Recipient:** The new user's email
**Content:** Welcome email with a one-time password setup link
**Why it matters:** Currently new users are created with a password set by the admin. A setup link is more secure.

**Complexity:** Medium (requires password reset token flow)

---

### 10. Two-Person Document Approval (Anti-Corruption Layer)

**What it is:**
When a registrar submits a new document, it enters a `pending` status. The institution admin
must separately approve it before it becomes active and publicly verifiable.
One person registers, a different person approves.

**Why it matters:**
Prevents a single corrupt employee from registering fake documents alone. Any fraudulent
registration requires two people to collude, which is significantly harder and creates a
clear audit trail pointing to both.

**How to implement:**
- Add `pending` to `DocumentStatus` enum
- Registrar submits → status is `pending`
- Institution admin sees pending documents → approves or rejects
- Only approved documents become `active` and verifiable

**Priority:** High
**Complexity:** Low to Medium

---

### 11. Public Institution Directory Page

**What it is:**
A public page at `/institutions` listing all approved institutions on DVS — their name, code,
type, and number of documents registered.

**Why it matters:**
An employer can see that AUCA is a verified institution on DVS before even scanning a QR code.
Builds trust in the platform itself. Also shows the platform is active and growing.

**Featured institutions on landing page:**
Add a boolean `is_featured` field to the Institution model. Super admin can mark institutions
as featured. Featured institutions appear in the animated marquee on the landing page.
Not all institutions appear — only the ones the admin selects.

**Priority:** High
**Complexity:** Very Low

---

### 12. Institution Type-Based Registration Forms

**What it is:**
Different institution types issue different documents with different required fields.
Universities need grade and department. Training centers need duration and score.

**Institution types and their fields:**

| Type | Required Fields |
|------|----------------|
| University | Holder name, Degree title, Department, Grade/Class, Year |
| Training Center | Holder name, Training title, Duration, Result, Year |
| Company | Recipient name, Document title, Reference number, Date |
| Government | Recipient name, Document type, Reference number, Issue date |

**Priority:** Medium
**Complexity:** Medium

---

## PHASE 2 — Important Features (Do After Phase 1)

---

### 13. Student / Document Holder Portal

**What it is:**
The biggest missing feature. Currently the flow is:
Institution → Document → QR → Verifier

The document holder (student, trainee) has no account, no way to see their own documents,
no way to share a verification link directly to an employer.

**What to add:**
- A separate login for document holders (using their national ID or email)
- A personal dashboard showing all documents issued to them across all institutions
- Ability to share a verification link directly to an employer via email or WhatsApp
- Ability to download their verified documents
- Notification when a document is revoked or disputed

**Why it matters:**
Makes the system 10x more useful and personal. The document holder becomes an active
participant, not just a passive subject.

**Priority:** High
**Complexity:** Medium to High (new user type, new portal, new flows)

---

### 14. Per-Document Verification History for Institutions

**What it is:**
Institutions can see how many times each of their documents has been verified, when, and from
where (IP/country). A simple table per document showing verification events.

**Why it matters:**
Institutions want to know their documents are being used. This data also helps DVS demonstrate
value when negotiating subscriptions.

**Priority:** Medium
**Complexity:** Low (data already exists in verification_logs table)

---

### 15. Analytics Dashboard with Charts

**What it is:**
Visual charts showing:
- Verifications over time (line chart)
- Most verified documents (bar chart)
- Verification outcomes breakdown (pie chart)
- Geographic distribution of verifiers (if possible)

**For institutions:** Their own document verification trends
**For super admin:** Platform-wide trends

**Priority:** Medium
**Complexity:** Medium (requires a charting library like Chart.js or Recharts)

---

### 16. File Hash Verification Endpoint

**Current status:**
SHA-256 hash of every uploaded PDF is stored in the database (`file_sha256` column).
But there is no endpoint where a verifier can upload a PDF and check if it matches the
registered original.

**What to add:**
A public endpoint `POST /verification/verify-file` where anyone can upload a PDF and
the system checks if its hash matches any registered document. If it matches, the document
details are returned. If not, it is flagged as potentially altered.

**Priority:** High
**Complexity:** Low (hash comparison logic, one endpoint)

---

### 17. SMS / Offline Verification

**What it is:**
An employer with no internet can send an SMS with the Document ID to a DVS number.
The system replies with the verification result via SMS.

**Why it matters:**
In Rwanda, internet access is not always guaranteed. An employer in a rural area should
still be able to verify a document.

**How to implement:**
- Integrate with an SMS gateway (e.g. Africa's Talking, which has Rwanda coverage)
- Set up an inbound SMS webhook
- Parse the Document ID from the SMS
- Reply with: VERIFIED / NOT FOUND / REVOKED + holder name + institution

**Priority:** Medium (important for Rwanda specifically)
**Complexity:** Medium

---

### 18. Document Holder Identity Verification (One-Time PIN)

**What it is:**
When someone verifies a document, the system can optionally send a one-time PIN to the
document holder's registered phone number. The verifier asks the holder to show the PIN,
confirming they are the actual holder and not just someone who copied the QR code.

**Why it matters:**
Closes the identity gap — the system currently confirms the document is real but cannot
confirm the person presenting it is the actual holder.

**Priority:** Medium
**Complexity:** Medium (requires phone number field on documents + SMS integration)

---

## PHASE 3 — Growth and Monetization (Do When Ready to Scale)

---

### 19. Monetization Structure

**Current status:** Free for all institutions (correct for pilot phase)

**Planned model:**

| Tier | Price | Limits |
|------|-------|--------|
| Free | RWF 0 | Up to 50 documents/month, basic verification |
| Starter | RWF 15,000/month | Up to 500 documents/month, email notifications |
| Professional | RWF 50,000/month | Unlimited documents, analytics, API access |
| Enterprise | Custom | Custom SLA, dedicated support, government integration |

**What needs to be built:**
- Subscription model in the database (institution tier, billing date, usage count)
- Usage tracking per institution per month
- Soft limit enforcement (warning at 80%, block at 100% for free tier)
- Payment integration (MTN Mobile Money, Airtel Money, card via Stripe or Flutterwave)
- Billing dashboard for institutions
- Invoice generation

**Priority:** High (needed before going to market)
**Complexity:** High

---

### 20. Third-Party API with API Key Authentication

**What it is:**
A public REST API that companies (job platforms, HR systems, government portals) can use
to verify documents programmatically without using the DVS UI.

**Example use case:**
A job platform like Akazi Kanoze integrates DVS. When a candidate uploads their certificate,
the platform automatically calls the DVS API to verify it and shows a "DVS Verified" badge
on the candidate's profile.

**What to build:**
- API key generation and management for institutions and third parties
- Rate-limited public verification endpoint with API key auth
- OpenAPI documentation for developers
- Webhook support — institutions register a URL and receive a POST when their documents are verified

**Priority:** High (major growth driver)
**Complexity:** Medium

---

### 21. Government Integration

**What it is:**
Integration with Rwanda government systems:
- NIDA (National ID) for identity verification of document holders
- REB (Rwanda Education Board) for automatic cross-checking of academic credentials
- MIFOTRA (Ministry of Public Service) for employment certificate verification

**Why it matters:**
This is the ultimate differentiator. No other private platform has this. If DVS becomes
the official verification layer for government-issued documents, it becomes irreplaceable.

**Priority:** High (long term)
**Complexity:** Very High (requires government partnerships and legal agreements)

---

### 22. Blockchain Anchoring (Tamper-Proof Audit Trail)

**What it is:**
Periodically anchor the DVS audit log chain hash to a public blockchain (e.g. Ethereum or
a cheaper chain like Polygon). This creates an immutable external proof that the audit log
has not been tampered with, even if the DVS database is compromised.

**Why it matters:**
The current chain hashing is excellent but it is self-contained — if someone with database
access modifies both the records and the hashes, there is no external proof. Blockchain
anchoring creates an external, independent proof that cannot be altered.

**Priority:** Medium (impressive differentiator, not urgent)
**Complexity:** Medium

---

### 23. Multi-Region Deployment and Load Balancing

**What it is:**
Deploying the system across multiple server regions with automated failover and load balancing.

**Why it matters:**
If a national exam concludes and 50,000 employers try to verify certificates in a single day,
a single server will struggle. Multi-region support ensures 99.99% uptime.

**Priority:** Low (needed at scale)
**Complexity:** High

---

### 24. CI/CD Automated Pipelines

**What it is:**
GitHub Actions workflows that run all tests on every push and automatically deploy to
production if all tests pass.

**Priority:** Medium
**Complexity:** Medium

---

### 25. Professional Penetration Testing

**What it is:**
Hiring an independent cybersecurity firm to attempt to break into DVS, forge documents,
or leak private keys. An external audit report proves the platform is bank-grade secure
to governments and institutions.

**Priority:** High (before national rollout)
**Complexity:** High (requires budget and external coordination)

---

## Summary Table

| # | Improvement | Phase | Priority | Complexity |
|---|-------------|-------|----------|------------|
| 1 | Landing page trust signals + institution marquee | 1 | High | Low |
| 2 | Expiry date UI on registration form | 1 | High | Low |
| 3 | PDF diagonal watermark | 1 | High | Very Low |
| 4 | Document holder photo | 1 | High | Low |
| 5 | Email: registration received | 1 | High | Very Low |
| 6 | Email: registration rejected | 1 | High | Low |
| 7 | Email: document revoked → holder | 1 | High | Low |
| 8 | Email: document disputed → institution | 1 | Medium | Very Low |
| 9 | Email: new user welcome + password link | 1 | Medium | Medium |
| 10 | Two-person document approval | 1 | High | Medium |
| 11 | Public institution directory + featured marquee | 1 | High | Very Low |
| 12 | Institution type-based forms | 1 | Medium | Medium |
| 13 | Student / document holder portal | 2 | High | High |
| 14 | Per-document verification history | 2 | Medium | Low |
| 15 | Analytics dashboard with charts | 2 | Medium | Medium |
| 16 | File hash verification endpoint | 2 | High | Low |
| 17 | SMS / offline verification | 2 | Medium | Medium |
| 18 | Document holder identity PIN | 2 | Medium | Medium |
| 19 | Monetization structure + payments | 3 | High | High |
| 20 | Third-party API + webhooks | 3 | High | Medium |
| 21 | Government integration (NIDA, REB) | 3 | High | Very High |
| 22 | Blockchain anchoring | 3 | Medium | Medium |
| 23 | Multi-region deployment | 3 | Low | High |
| 24 | CI/CD pipelines | 3 | Medium | Medium |
| 25 | Professional penetration testing | 3 | High | High |

---

## Design Principle for All Improvements

Every improvement added to DVS must follow this rule:

> **The verifier enters one ID or scans one QR code and gets an immediate, clear result. Nothing more is required from them.**

No accounts. No forms. No waiting. The complexity lives in the backend. The user experience stays simple.

---

*This document is maintained by the DVS project team and updated as the system evolves.*
