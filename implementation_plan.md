# Implementation Plan — Resolving DVS Architectural and Functional Critiques

This plan details how to resolve the critical functional and security feedback received on the Digital Verification System (DVS), elevating it to a privacy-first, resilient, enterprise-grade credentialing platform.

---

## Proposed Architectural Enhancements

We will implement four core updates to address the feedback:

1. **Privacy & Consent (Verification PINs)**
   - **Level 1 (Public)**: Anyone scanning the QR or querying the public Document ID gets only basic metadata confirmation (e.g. name, institution, document type, status) and a prompt to enter a PIN to unlock detailed transcript evidence.
   - **Level 2 (Detailed Verification)**: Entering a valid Verification PIN unlocks the academic courses, grades, GPA, and associated documents.
   - We will generate a secure, random **6-digit Verification PIN** when a document is registered, save its hash in the database, and display it once to the registrar to print on the certificate.

2. **Maker-Checker Workflow (Dual Authorization)**
   - Introduce `pending_approval` status to `DocumentStatus` enum.
   - When a user with the **Registrar** role submits a document, it enters the `pending_approval` state. In this state, it is *not* cryptographically signed, no QR is stamped, and it is *not* publicly verifiable.
   - An **Institution Admin** must review the draft and click **Approve** in the dashboard.
   - Upon Admin approval, the system generates the digital signature, dynamically creates and stamps the QR code/watermark, and sets the status to `active`.
   - Documents registered directly by an **Institution Admin** bypass this state and activate immediately.

3. **Bulk Import Resilience (Row-by-Row Transactions)**
   - Modify the `/documents/bulk` endpoint to process and commit each row independently inside its own database transaction savepoint.
   - Return a JSON response detailing exactly which rows succeeded (with Document IDs) and which rows failed (with line numbers and specific validation error details), allowing the admin to correct only the failed rows.

4. **Distributed Scale & Dynamic QR Generation**
   - Eliminate physical QR image files on the local disk.
   - Add a dynamic endpoint `GET /api/v1/verification/{public_document_id}/qr` that generates QR code bytes in-memory and serves them directly as a PNG response.
   - Update `embed_qr_in_pdf` to accept in-memory QR image bytes instead of a file path.

---

## User Review Required

> [!IMPORTANT]
> **Verification PIN Generation**: PINs will be randomly generated 6-digit numeric codes. We will display the plaintext PIN to the registrar *only once* at the time of creation (and in the dashboard view for authorized institution users) so they can print/deliver it. The database will store only a SHA-256 hash of the PIN to prevent leakage.
>
> **Maker-Checker Role Restriction**: A Registrar cannot approve their own drafts. Approval must be done by an Institution Admin. If an Institution Admin creates a document, it activates immediately.

---

## Open Questions

None at this time. All feedback from the audits matches standard business logic in enterprise credential systems.

---

## Proposed Changes

### 1. Database Schema & Migrations

#### [MODIFY] [enums.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/models/enums.py)
- Add `pending_approval = "pending_approval"` to `DocumentStatus`.

#### [MODIFY] [document.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/models/document.py)
- Add `verification_pin_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)` to `Document` model.

#### [NEW] [Alembic Migration](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/alembic/versions/05a633039720_add_verification_pin_and_pending_.py)
- Alembic migration script adding `verification_pin_hash` to `documents` table and updating `document_status` enum.

---

### 2. Backend Services

#### [MODIFY] [qr.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/services/qr.py)
- Add a new helper `generate_qr_bytes(verify_url: str) -> bytes` to produce PNG bytes in memory using `qrcode`.

#### [MODIFY] [pdf_embed.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/services/pdf_embed.py)
- Update `embed_qr_in_pdf` to accept `qr_bytes: bytes` instead of a file path, loading the bytes directly into the canvas.

#### [MODIFY] [document_service.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/services/document_service.py)
- Update `create_document_record` to:
  - Check if the actor is `registrar`. If so, default status to `pending_approval`.
  - Skip digital signature generation, QR code generation, and PDF stamping if status is `pending_approval`.
  - Generate a random 6-digit `verification_pin` if status is `active`, hashing it before saving.
  - Return both the document row and the plaintext `verification_pin` (if generated).
- Add an `approve_document_record(db, actor, public_document_id) -> tuple[Document, str]` function to:
  - Validate that the actor is an `institution_admin`.
  - Set status to `active`.
  - Generate the Verification PIN, hash it, and save it.
  - Generate and stamp the QR code and watermark onto the uploaded PDF.
  - Generate the cryptographically signed payload for the document.
  - Log to the audit log.

#### [MODIFY] [verification_service.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/services/verification_service.py)
- Modify `verify_document_and_log` to support a `verification_pin: str | None` parameter:
  - If status is `pending_approval`, return `NOT_FOUND` or a specific message (e.g. "Draft document pending institutional approval").
  - If status is `active`, check if the provided PIN hash matches `verification_pin_hash`.
  - If a valid PIN is provided, return Level 2 (full detailed response with transcript).
  - If the PIN is missing or invalid, return Level 1 (redacted response showing only graduate name, document type, institution, and status, with `details_locked=True`).

---

### 3. Backend Endpoints

#### [MODIFY] [documents.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/api/v1/endpoints/documents.py)
- Modify `create_document` to return the plaintext `verification_pin` in the payload if generated.
- Add `POST /{public_document_id}/approve` endpoint to approve a pending document.
- Refactor `bulk_register_documents` (`POST /bulk`) to:
  - Process rows individually inside transaction savepoints (`db.begin_nested()`).
  - Successfully commit and register individual documents that pass validation.
  - Accumulate failures (line number, errors) in a detailed result and return them.
  - Generate and return PINs for successfully registered `active` documents (if registered by admin).

#### [MODIFY] [verification.py](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-backend/app/api/v1/endpoints/verification.py)
- Add a new endpoint `GET /{public_document_id}/qr` to dynamically stream the generated QR code bytes.
- Update `verify_document` (`GET /{public_document_id}`) to accept an optional `pin` query parameter and forward it to the service.

---

### 4. Frontend UI Pages & Components

#### [MODIFY] [Verification Detail](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-frontend/app/verify/%5BdocumentId%5D/page.tsx)
- Check if `details_locked` is true in the response.
- Render a secure prompt: "Detailed transcript locked. Please enter the 6-digit Verification PIN to view academic grades."
- Include an input field to submit the PIN, which re-fetches the details from the API.

#### [MODIFY] [Institution Documents Dashboard](file:///c:/Users/FH%20Technology%20Ltd/Desktop/DVS/dvs-project/dvs-frontend/app/dashboard/documents/page.tsx)
- Support displaying a "Pending Approval" status badge.
- Render an **Approve** button for institution admins next to pending documents.
- Display the Verification PIN on the document detail page to institutional users.

---

## Verification Plan

### Automated Tests
- Create a test file `tests/test_maker_checker_flows.py` to assert:
  - Documents registered by registrars start as `pending_approval` with no signature/stamping.
  - Admins can approve them, updating status to `active` and generating keys/signatures.
  - Registrars cannot approve documents.
  - Accessing `/verification/{id}` without a PIN redacts transcripts.
  - Accessing with a correct PIN returns full transcripts.
  - Bulk imports successfully register valid rows and report specific validation failures on invalid rows without rolling back the entire file.
- Run `pytest` to confirm all tests pass.

### Manual Verification
1. Log in as a Registrar. Register a student certificate. Confirm it is marked "Pending Approval" and cannot be verified publicly.
2. Log in as an Admin. View the documents list, review the pending document, and click Approve. Confirm it becomes "Active".
3. Verify the approved document via QR/URL. Enter the Verification PIN to confirm it unlocks the detailed transcript.
4. Upload a CSV with mixed valid/invalid rows. Confirm valid rows are created and invalid rows are outputted in an error table.
