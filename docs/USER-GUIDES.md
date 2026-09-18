# DDVS — User & Operational Guides

> **Project:** Digital Document Verification System (DDVS)  
> **Target Audience:** Institution Administrators, Registrars, Students/Holders, System Administrators, Auditors  
> **Last Updated:** 2026-09-18  

---

## Table of Contents

1. [Institution Staff Guide](#1-institution-staff-guide)
   - [Onboarding Checklist](#onboarding-checklist)
   - [Creating & Submitting Credentials](#creating--submitting-credentials)
   - [Maker-Checker Approval Workflow](#maker-checker-approval-workflow)
   - [Bulk Upload via CSV/ZIP](#bulk-upload-via-csvzip)
2. [Student / Holder Portal Guide](#2-student--holder-portal-guide)
   - [Login via Secure OTP](#login-via-secure-otp)
   - [Viewing & Downloading Credentials](#viewing--downloading-credentials)
   - [Verification History & Access Logs](#verification-history--access-logs)
3. [System Administration & Oversight Guide](#3-system-administration--oversight-guide)
   - [Institution Management](#institution-management)
   - [Audit Chain Verification](#audit-chain-verification)
   - [System Health Monitoring](#system-health-monitoring)
4. [Public Verifier Guide](#4-public-verifier-guide)
   - [QR Code Scanning & ID Lookup](#qr-code-scanning--id-lookup)
   - [PIN-Protected Evidence Unlock](#pin-protected-evidence-unlock)
   - [Interpreting Verification Verdicts](#interpreting-verification-verdicts)

---

## 1. Institution Staff Guide

### Onboarding Checklist
When an educational or TVET institution is registered in DDVS:
1. **Upload Institution Logo**: Navigate to **Settings → Institution Profile** and upload a PNG/JPEG/WebP logo.
2. **Review Quota Allotment**: Check your remaining credential issuance quota in the **Billing & Plan** tab.
3. **Configure User Roles**: Ensure separate accounts exist for Registrars (creators) and Institution Admins (approvers).

### Creating & Submitting Credentials
1. Navigate to **Documents → Create Document Wizard**.
2. **Step 1 — Holder Information**: Enter the student's email, name, national ID/student number, and program details.
3. **Step 2 — Document Details**: Select document type (Degree, Certificate, Transcript, etc.), issue year, grade/class, and upload the source PDF.
4. **Step 3 — Confirmation**: Review entered metadata. Upon submission, the document status is set to `pending_approval`.

### Maker-Checker Approval Workflow
* **Rule**: To prevent unauthorized issuance, a Registrar cannot approve a document they created.
* **Approval Step**: An `institution_admin` logs in, navigates to **Pending Approvals**, reviews the submitted source PDF and academic records, and clicks **Approve & Stamp**.
* **Cryptographic Stamping**: Upon approval:
  - A unique ULID-based `public_document_id` and QR code are embedded into the PDF.
  - The document payload snapshot is cryptographically signed using the institution's key.
  - An HMAC audit log entry is recorded.

### Bulk Upload via CSV/ZIP
1. Go to **Documents → Bulk Upload**.
2. Prepare a CSV manifest mapping student IDs, document types, and PDF filenames.
3. Upload the manifest CSV and the ZIP archive containing PDFs.
4. The system validates magic bytes, sanitizes input, processes batch records, and surfaces an audited summary.

---

## 2. Student / Holder Portal Guide

### Login via Secure OTP
1. Access the Student Portal at `/student-login`.
2. Enter your registered email address.
3. Retrieve the 6-digit one-time password (OTP) sent to your inbox and submit it to establish an HttpOnly secure session.

### Viewing & Downloading Credentials
* Access your dashboard at `/dashboard/student`.
* View all credentials issued in your name across participating institutions.
* Click **Download PDF** to obtain your cryptographically stamped, official PDF document.

### Verification History & Access Logs
* View who has verified your credentials and when under **Verification History**.
* Ensure total visibility into public or third-party employer verification activity.

---

## 3. System Administration & Oversight Guide

### Institution Management
* Super-admins access **Admin Console → Institutions**.
* Approve pending institution registrations, manage active institutions, or suspend compromised issuers (which immediately invalidates verification for that issuer's documents).

### Audit Chain Verification
* Access **Admin Console → Audit Logs**.
* Click **Verify Audit Chain Integrity** to execute HMAC key chain validation across all system audit entries.
* Export full audit logs to protected CSV format for formal compliance reporting.

### System Health Monitoring
* Access **Admin Console → System Health** (`/dashboard/health`).
* Monitor real-time status and latencies for PostgreSQL Database, MinIO File Storage, and Redis Cache.

---

## 4. Public Verifier Guide

### QR Code Scanning & ID Lookup
* Anyone (employers, embassy officials, universities) can scan the QR code on a physical/digital DDVS document or visit `/verify/<document_id>`.
* The system queries the authoritative DDVS registry and returns a real-time verification verdict.

### PIN-Protected Evidence Unlock
* Basic verification shows document authenticity without revealing sensitive personal grades.
* Enter the 6-digit Verification PIN (or Holder OTP) to unlock detailed academic transcripts and course records.

### Interpreting Verification Verdicts
* **VALID**: Document is authentic, active, and signed by a verified institution.
* **TAMPERED**: Document fails cryptographic integrity checks; content has been modified after signing. DO NOT TRUST.
* **REVOKED**: Issuer has officially cancelled this document.
* **EXPIRED**: Validity timeframe has passed.
* **ISSUER_SUSPENDED**: Issuing institution status is currently inactive.
