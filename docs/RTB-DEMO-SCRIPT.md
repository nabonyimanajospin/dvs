# DDVS — RTB Live Demonstration Script

> **System:** Digital Document Verification System (DDVS)  
> **Partner:** Rwanda TVET Board (RTB) — Digitalization Division  
> **Presenter:** Mr. Jospin Nabonyimana, AUCA Final-Year IT  
> **Purpose:** Live evaluation walkthrough of all 15 DDVS core modules and specific objectives.  

---

## Demonstration Flow Overview

| Step | Module Covered | Target Action | Verification Point |
|---|---|---|---|
| **1. System Bootstrap & RBAC** | Module 1 & 15 | Super Admin login & user role inspection | Active sessions, argon2 hashing, RBAC matrix enforcement |
| **2. Multi-Institution Portal** | Module 2 & 10 | Inspect IPRC/RTB institution dashboard | Institution-scoped isolation & logo assets |
| **3. Credential Issuance** | Module 3 & 4 | Registrar submits document → Admin approves | Maker-checker enforcement, PDF hashing, QR stamp |
| **4. Cryptographic Signature** | Module 5 | Inspect signature & V2 snapshot JSON | Signed canonical JSON & SHA-256 stamped hash binding |
| **5. Public QR Verification** | Module 6 & 7 | Scan QR code & perform ID lookup | Instant status check without trusting client params |
| **6. Evidence PIN Unlock** | Module 7 & 11 | Enter Verification PIN / Student OTP | Detailed academic records unlock & verification audit log |
| **7. Tamper Detection Test** | Module 8 & 9 | Alter stamped PDF bytes and re-verify | Hash mismatch immediately triggers `TAMPERED` status |
| **8. Audit Chain & Reports** | Module 12 & 14 | Verify HMAC audit chain & export CSV | Cryptographic audit chain integrity verification |

---

## Step-by-Step Script Instructions

### Step 1: Login & Role Authorization
1. Open browser to `http://localhost:3000/login` (or live production URL).
2. Log in as `institution_admin@rtb.gov.rw`.
3. Highlight that authentication uses secure HttpOnly JWT tokens with refresh rotation.

### Step 2: Maker-Checker Issuance Flow
1. Log in as `registrar@rtb.gov.rw`.
2. Navigate to **Documents → Create Document Wizard**.
3. Create a **Diploma in Information Technology** for student `STU-2026-001` (Email: `student@auca.ac.rw`).
4. Attempt to approve the document as the registrar:
   * **Expected Result**: Blocked by Maker-Checker constraint (`403 Forbidden`).
5. Log in as `institution_admin@rtb.gov.rw`, navigate to **Pending Approvals**, and click **Approve & Stamp**.

### Step 3: Public QR Code & Verification
1. Click **View Public Document**.
2. Point out the embedded QR code pointing to `/verify/<public_document_id>`.
3. Open an incognito window and scan/navigate to the verification URL.
4. **Expected Result**: Page displays `✓ VALID — Document is Valid & Authentic` with issuing institution metadata.

### Step 4: PIN-Protected Academic Transcript Unlock
1. On the public verify page, click **Unlock Detailed Academic Evidence**.
2. Enter the 6-digit Verification PIN.
3. **Expected Result**: The full course list, grades, semester records, and PDF Tamper Seal are displayed safely.

### Step 5: Tamper Detection Demonstration
1. Open the downloaded PDF in a text editor or hex modifier and alter a single byte in the academic content.
2. Attempt to upload/verify the modified PDF via the verify interface.
3. **Expected Result**: System computes SHA-256 checksum mismatch and immediately displays:  
   `⚠️ WARNING: TAMPERED RECORD — Fails cryptographic integrity checks.`

### Step 6: Audit Chain Integrity Audit
1. Log in as `auditor@rtb.gov.rw` (or Super Admin).
2. Navigate to **Admin Console → Audit Logs**.
3. Click **Verify HMAC Audit Chain**.
4. **Expected Result**: System iterates through every historical audit node and confirms:  
   `Audit Chain Integrity: 100% Intact (0 tampered nodes)`.
