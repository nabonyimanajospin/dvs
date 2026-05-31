# DVS — Future Improvements
### Planned Enhancements Beyond Current Prototype
**Project:** Digital Verification System (DVS)  
**Author:** Confidential — AUCA Final Year Student  
**Status:** Living document — updated as the system evolves

---

## Overview

This document describes planned improvements to DVS beyond the current working prototype. These improvements are organized by priority and complexity. Some can be done immediately after deployment. Others require institutional partnerships or government involvement.

The goal of every improvement listed here is the same: keep the system simple for users while making it more secure, more trustworthy, and more useful.

---

## 1. Email Notifications — What Is Built and What Is Missing

### What Is Already Built

The production system has a fully working email service (`email_service.py`). It sends emails via SMTP and falls back to logging if SMTP is not configured. The following emails are **already automated**:

| Trigger | Recipient | Status |
|---------|-----------|--------|
| Institution approved | Institution's official email | ✅ Built |
| Institution suspended | Institution's official email | ✅ Built |
| Institution reactivated | Institution's official email | ✅ Built |

These emails go **from DVS to the institution** — they are outgoing system notifications, not a contact form. The institution's email address is the one they registered with. Every email includes the DVS support address (`support@dvs.rw`) as a clickable link so the institution can reply or reach out.

To enable emails in production, configure these in `dvs-backend/.env`:
```
SMTP_HOST=smtp.yourmailprovider.com
SMTP_PORT=587
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM=noreply@dvs.rw
SUPPORT_EMAIL=support@dvs.rw
```
Recommended providers: AWS SES, SendGrid, or Mailgun.

---

### What Is Missing — Email Gaps to Fill

#### 1a. Email: Registration Request Received
**Trigger:** Institution submits registration form  
**Recipient:** Institution's official email  
**Content:** Confirmation that the request was received and is under review  
**Why it matters:** Without this, institutions have no confirmation their form worked. They are left wondering.

**How to implement:**
- Call `send_institution_request_received(name, email)` at the end of `create_institution_request()` in `institution_service.py`
- Add the function to `email_service.py`

**Complexity:** Very low — one function, one call

---

#### 1b. Email: Registration Request Rejected
**Trigger:** Super admin rejects an institution's registration  
**Recipient:** Institution's official email  
**Content:** Rejection notice with the reason, and instructions to reapply or contact support  
**Why it matters:** Currently rejected institutions receive nothing. They simply never hear back.

**How to implement:**
- Add `reject_institution()` action in `admin_service.py` (currently only approve/suspend/reactivate exist)
- Call `send_institution_rejected(name, email, reason)` inside it
- Add the function to `email_service.py`

**Complexity:** Low — one new admin action, one email function

---

#### 1c. Email: Document Revoked — Holder Notification
**Trigger:** Institution revokes a document  
**Recipient:** Document holder's personal email  
**Content:** "Your document [ID] has been revoked by [Institution]. Reason: [reason]. Contact [support] if you believe this is an error."  
**Why it matters:** A person deserves to know when their document status changes. Without this, someone could lose a job opportunity without ever knowing their certificate was revoked.

**How to implement:**
- Add optional `holder_email` field to the document registration form and `Document` model
- Call `send_document_revoked(holder_name, holder_email, public_id, reason)` inside `revoke_document_record()` in `document_service.py`
- Add the function to `email_service.py`

**Complexity:** Low — one extra field, one email trigger

---

#### 1d. Email: Document Disputed — Institution Notification
**Trigger:** Public user disputes a revoked document  
**Recipient:** Institution's official email  
**Content:** "Document [ID] has been disputed by the holder. Please review and take action in your DVS dashboard."  
**Why it matters:** Disputes are currently recorded in the database but the institution is never notified. They would only see it if they log in and check.

**How to implement:**
- Call `send_document_disputed(institution_name, institution_email, public_id)` inside `dispute_document_record()` in `document_service.py`
- Add the function to `email_service.py`

**Complexity:** Very low — one email trigger

---

#### 1e. Email: New User Welcome + Password Setup
**Trigger:** Institution admin creates a new registrar or auditor user  
**Recipient:** The new user's email  
**Content:** "You have been added to [Institution] on DVS. Your login email is [email]. Set your password here: [link]."  
**Why it matters:** Currently new users are created with a password set by the admin. A welcome email with a password-set link is more secure and professional.

**How to implement:**
- Generate a one-time password-reset token on user creation
- Call `send_new_user_welcome(email, institution_name, reset_link)` inside `create_institution_user()` in `admin_service.py`
- Add the function to `email_service.py`

**Complexity:** Medium — requires a password reset token flow

---

#### 1f. Email: Suspicious Verification Activity Alert
**Trigger:** Rate limiter detects repeated failed verification attempts from the same IP  
**Recipient:** DVS super admin email  
**Content:** Alert with IP address, attempt count, and timestamp  
**Why it matters:** The rate limiter already blocks abuse, but the admin currently has no visibility into when it is triggered.

**How to implement:**
- Call `send_rate_limit_alert(ip, attempt_count)` inside the rate limiter when threshold is exceeded
- Add the function to `email_service.py`

**Complexity:** Low — one email trigger in the existing rate limiter

---

**Complexity summary for all email gaps:** Low to Medium — the email service infrastructure is already built. These are additions, not rewrites.

---

## 2. QR Code Embedded in PDF Certificate

**Current status: IMPLEMENTED**

When an institution uploads the original PDF during document registration, the system automatically embeds the QR code and Document ID into the top-right corner of the first page and returns a downloadable stamped PDF.

**What is already done:**
- PDF upload during registration
- QR code embedded flush into the top-right corner
- White background with DVS VERIFIED label and document ID
- Stamped PDF served as a static file for download
- SHA-256 hash of the original file stored in the database

**What remains — logic only:**
- File hash verification during verification: when a verifier uploads a PDF, the system should compute `sha256(uploaded_file)` and compare it to the stored `file_sha256`. If they match, the file is byte-for-byte identical to the original registered document. If they differ, the file was modified after registration. The database column `file_sha256` already stores the hash — only the comparison endpoint needs to be built.

---

## 3. Document Holder Photo

**What it is:**
When registering a document, the institution optionally uploads a photo of the document holder. When an employer verifies the document, they see the photo alongside the details.

**Why it matters:**
This closes the photocopy loophole. Someone could copy a real certificate and present it as their own. If the verifier sees a photo that does not match the person in front of them, fraud is immediately detected without any technical knowledge.

**How to implement:**
- Add optional photo upload field to registration form
- Store photo in file storage (local or S3)
- Display photo on verification result page

**Complexity:** Low — standard file upload and display

---

## 4. Two-Person Document Approval (Anti-Corruption Layer)

**What it is:**
When a registrar submits a new document, it enters a `pending` status. The institution admin must separately approve it before it becomes active and publicly verifiable. One person registers, a different person approves.

**Why it matters:**
This prevents a single corrupt employee from registering fake documents alone. Any fraudulent registration requires two people to collude, which is significantly harder and creates a clear audit trail pointing to both.

**How to implement:**
- Add `pending` to `DocumentStatus` enum
- Registrar submits → status is `pending`
- Institution admin sees pending documents in dashboard → approves or rejects
- Only approved documents become `active` and verifiable

**Complexity:** Low to medium — one extra status, one approval endpoint, one UI panel

---

## 5. Institution Type-Based Registration Forms

**What it is:**
Different types of institutions issue different types of documents with different required fields. Universities need grade and department. Training centers need duration and score. Companies need reference number and document title.

When an institution registers and is approved, the admin assigns their institution type. From that point, the registration form they see is tailored to their type.

**Why it matters:**
It keeps the form simple for each institution — they only see fields relevant to them. It also ensures data consistency across the platform — all university certificates have the same structure, all training certificates have the same structure.

**Institution types and their fields:**

| Type | Required Fields |
|------|----------------|
| University | Holder name, Degree title, Department, Grade/Class, Year |
| Training Center | Holder name, Training title, Duration, Result, Year |
| Company | Recipient name, Document title, Reference number, Date |
| Government | Recipient name, Document type, Reference number, Issue date |

**Complexity:** Medium — conditional form rendering, institution type field

---

## 6. Verification Rate Limiting (Public Endpoint Protection)

**What it is:**
The public verification endpoint is currently open to unlimited requests. A malicious actor could write a script to try thousands of Document IDs and harvest valid ones. Rate limiting restricts how many verification requests can come from a single IP address in a given time window.

**Why it matters:**
Protects student data from automated scraping. Even though Document IDs are random and hard to guess, rate limiting adds an important layer of protection.

**How to implement:**
- Use Redis or an in-memory store to track requests per IP
- Allow maximum 30 verifications per IP per minute
- Return `RATE_LIMITED` status when exceeded

**Complexity:** Low — already scaffolded in the codebase

---

## 7. Bulk Document Registration

**Current status: IMPLEMENTED**

Institutions can register multiple documents at once either by uploading a CSV file or filling a manual table in the browser. The system validates each row, registers all valid ones, generates IDs and QR codes, and returns a detailed result showing successes and failures with exact row numbers.

**What remains:**
- Bulk registration does not support PDF upload per row — each bulk-registered document gets a QR code only, not a stamped PDF. Adding per-row PDF upload in bulk is a future enhancement.

---

## 8. Public Institution Directory

**What it is:**
A public page listing all approved institutions on the DVS platform — their name, code, and the number of documents they have registered.

**Why it matters:**
Builds trust. An employer can see that AUCA is a verified institution on DVS before even scanning a QR code. It also shows the platform is active and growing.

**Complexity:** Very low — one public endpoint, one page

---

## 9. Analytics Dashboard for Institutions

**What it is:**
A simple dashboard showing the institution how many documents they have registered, how many verifications have been performed on their documents, and which documents have been checked most recently.

**Why it matters:**
Institutions want to know their documents are being used and verified. This data also helps DVS demonstrate value when negotiating subscriptions.

**Complexity:** Low — aggregate queries on existing data

---

## 10. Production Deployment Hardening

**What it is:**
Moving from the current development setup to a production-ready deployment:
- Replace SQLite with PostgreSQL (already done)
- Deploy on a real server with HTTPS
- Use environment variables for all secrets
- Add proper logging and error monitoring (Sentry)
- Set up automated database backups

**Why it matters:**
The system cannot be used by real institutions running on a laptop. A real server with HTTPS and backups is the minimum requirement for any institution to trust the platform.

**Complexity:** Medium — infrastructure work, not code changes

---

## Summary Table

| # | Improvement | Priority | Complexity | Phase |
|---|-------------|----------|------------|-------|
| 1a | Email: registration received (confirmation) | High | Very Low | Phase 1 |
| 1b | Email: registration rejected (with reason) | High | Low | Phase 1 |
| 1c | Email: document revoked → holder notified | High | Low | Phase 1 |
| 1d | Email: document disputed → institution notified | Medium | Very Low | Phase 1 |
| 1e | Email: new user welcome + password setup link | Medium | Medium | Phase 1 |
| 1f | Email: suspicious activity alert → admin | Medium | Low | Phase 2 |
| 2 | QR embedded in PDF + auto-fill verify | High | Medium | Phase 2 |
| 3 | Document holder photo | High | Low | Phase 1 |
| 4 | Two-person document approval | Medium | Medium | Phase 1 |
| 5 | Institution type-based forms | Medium | Medium | Phase 1 |
| 6 | Verification rate limiting | High | Low | Phase 1 |
| 7 | Bulk document registration | Medium | Medium | Phase 2 |
| 8 | Public institution directory | Low | Low | Phase 1 |
| 9 | Analytics dashboard | Low | Low | Phase 2 |
| 10 | Production deployment hardening | Critical | Medium | Phase 1 |
| 11 | Multi-Region Database & Load Balancing | Low | High | Phase 3 |
| 12 | CI/CD Automated Pipelines | Medium | Medium | Phase 3 |
| 13 | Professional Penetration Testing | High | High | Phase 3 |

---

## 11. Multi-Region Database & Load Balancing

**What it is:**
Deploying the PostgreSQL database across multiple server regions (e.g., AWS Multi-AZ) with automated failover, and using load balancers to distribute incoming verification traffic.

**Why it matters:**
If a national exam concludes and 50,000 employers try to verify certificates in a single day, a single local server might struggle. Multi-region support ensures 99.99% uptime and means the system never goes offline even during massive traffic spikes.

**Complexity:** High — requires advanced cloud infrastructure.

---

## 12. Continuous Integration & Deployment (CI/CD)

**What it is:**
Automated testing pipelines (like GitHub Actions) that run every time new code is pushed. If all backend and frontend tests pass, the code is automatically deployed to production servers with zero downtime.

**Why it matters:**
It allows developers to push rapid updates, fix UI bugs, and add new features without taking the verification website offline or risking breaking existing logic.

**Complexity:** Medium — writing comprehensive automated test suites.

---

## 13. Professional Penetration Testing

**What it is:**
Hiring an independent third-party cybersecurity firm of ethical hackers to attempt to break into the DVS system, forge documents, or leak the private keys.

**Why it matters:**
While the internal cryptographic logic (`Ed25519` and hashing) is incredibly solid, bringing an external audit report to pitch meetings proves to governments and universities that the platform is practically bank-grade secure.

**Complexity:** High — requires budget and external coordination.

---

## Design Principle for All Improvements

Every improvement added to DVS must follow this rule:

> **The verifier enters one ID or scans one QR code and gets an immediate, clear result. Nothing more is required from them.**

No accounts. No forms. No waiting. The complexity lives in the backend. The user experience stays simple.

---

*This document is maintained by the DVS project author and updated as the system evolves.*
