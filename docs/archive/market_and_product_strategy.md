# DDVS — Market and Product Strategy Analysis

> **Product status (August 2026):** Pilot-ready platform — see [README.md](./README.md) for implemented features (PDF stamping, maker–checker, student portal, logo upload, institution sidebar, etc.). This document is **strategy context**, not a feature spec.

This document outlines strategic analysis for **Digital Document Verification System (DDVS)** — competitors, positioning, and pilot priorities.

---

## Executive Summary

Your boss’s skepticism is a common hurdle for new projects, but it is countered by the most valuable metric in software development: **real customer validation**. 
- You have **one training center impressed and ready to pilot**.
- You have **TVET Rwanda reviewing the platform**.

These signals are significantly more important than spectators' opinions. As the other AI noted, your target is not to prove that your idea is 100% original, but to build something that your target customers will actively choose to use.

---

## Competitor Landscape in Rwanda

A scan of the Rwandan digital landscape reveals that document verification exists, but in highly fragmented or bundled formats:

| Provider | Core Service | DVS Competitive Opportunity |
| :--- | :--- | :--- |
| **GBOX Rwanda** | Managed Learning Management System (LMS). QR verification is just an add-on feature. | **Standalone Simplicity**: Many schools/NGOs already have an LMS (or use Excel) and don't want to migrate to a new LMS just to issue certificates. DVS works with any existing system. |
| **NESA / RSB / Irembo** | Single-institution portals (verify only their own official documents). | **Shared Credential Platform**: A single portal where employers can verify degrees, driving school certs, driving licenses, and NGO credentials in one place. |
| **GovCA** | National digital signature infrastructure. | **Developer/User-facing Layer**: DVS sits on top of this, providing the end-user interfaces, QR PDF stamping, and student portals. |

---

## How DVS Beats GBOX (The Strategic Gaps)

To make DVS (or "DDVS") the preferred option, we must focus on the gaps GBOX and others do not solve:

### 1. LMS Independence & Standalone Integration
*   **The GBOX approach**: "Buy our LMS, manage courses, and get verified certificates."
*   **The DVS approach**: "Keep your current system (Moodle, Canvas, Excel, or custom software). We handle the secure credentialing and digital signatures as a standalone service."
*   **Why it wins**: It dramatically lowers the switching costs and onboarding friction for institutions.

### 2. Multi-Document Support (Beyond Academic Certificates)
GBOX focuses strictly on academic training certificates. DVS is architected to handle **7 distinct evidence profiles** out of the box (configured in the database via `EvidenceType`):
*   `full_transcript` (Degrees, transcripts)
*   `training_record` (Trainee modules without grades)
*   `completion` (Bootcamps, short courses, NGO programs)
*   `attendance` (Conferences, seminars)
*   `membership` (Professional boards, institutes)
*   `clearance` (Government clearances, work history)
*   `none` (Basic QR certificate only)

### 3. Privacy-First Consent Flow (Compliance with Rwanda Law N° 058/2021)
Exposing transcripts and grades publicly without explicit permission is a violation of data privacy laws. 
*   **DVS Solution**: Scanning a QR code only shows basic public status ("This is a valid certificate issued to John Doe"). Detailed course records, GPA, and transcript PDF downloads are locked behind a **Verification PIN or dynamic Email OTP** sent to the holder.

### 4. API-First Integration for Employers
*   Instead of HR managers manually scanning QR codes one-by-one, DVS provides a third-party REST API with API keys. 
*   Large hiring platforms (e.g., Akazi Kanoze or job portals) can automate certificate checks programmatically.

### 5. Multi-Tenant Lifecycle and Chain Integrity
*   **Maker-Checker Workflow**: Registrar enters the document; Institution Admin approves and triggers the Ed25519 digital signature.
*   **Audit Chain Hashing**: Every action in the system is linked cryptographically in an audit chain, making database tampering immediately visible.

---

## Immediate Roadmap to Prepare for the Pilot

To ensure the first training center has a premium experience and TVET Rwanda is impressed, we should focus on the following high-priority logic and validation updates:

### 1. Robust Date Validations
*   **Problem**: Currently, you can enter future issuance dates for documents or impossible dates for student registration.
*   **Fix**: Introduce strict server-side and client-side validation preventing future years/dates from being registered for graduation/issuance, ensuring high data accuracy.

### 2. Reliable Email OTP & Proof Token Flow
*   **Problem**: You noticed that after verifying once, the PDF downloaded without requiring a code again, or the flow was confusing.
*   **Fix**: Ensure public PDF downloads require a valid, short-lived `proof_access_token` generated upon verifying the OTP code. The public PDF download route must strictly validate this token.

### 3. Resilient Bulk CSV Imports
*   **Problem**: CSV uploads fail atomically (all-or-nothing rollbacks) if there is an error in one row.
*   **Fix**: Update the bulk upload endpoints to process row-by-row, returning a detailed report of which rows succeeded and which failed (with line numbers and error reasons) so registrars don't have to restart.

### 4. Developer API Keys Interface
*   Provide a basic UI and backend service for institutions to generate API keys for employer integrations.
