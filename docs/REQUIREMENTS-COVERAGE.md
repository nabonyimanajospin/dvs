# Requirements coverage

Each module and UI element from the project requirements, with where to find it in the running system. "Built" means it exists and is covered by tests; the few places where the system deliberately does something different are explained at the end, not hidden.

Roles: **PA** platform administrator (`/dvs-admin`, then `/admin`), **IA** institution administrator, **RG** registrar (authorised credential officer), **AU** auditor, **PUB** public verifier, **HOLDER** document holder (`/student/login`).

The header on every page reads **Digital Document Verification System (DDVS)** with the line *Secure Digital Credential Issuance, Verification & Tamper Detection Platform* (full on wide screens, compact on phones).

## The central workflow
Institution → Digital Credential → Cryptographic Signature → Unique QR Code → Verification → Tamper Detection → Authenticity Result → Audit Record

Shown as eight numbered steps with live figures, a status for each, and a button to the screen for each step: **Institution portal → How it works** (`/dashboard/workflow`).

## 1. User & Access Management
| Element | Where |
|---|---|
| Login with email and password | `/login` (institutions), `/dvs-admin` (platform), `/student/login` (holders, one-time code) |
| Role-based redirection | Each role lands on its own area after sign-in |
| User table: add, edit, deactivate | Institution: **Team Users**. Platform: **All users**, **Create user** |
| Role assignment | Team Users, change role |
| Permission matrix | Team Users, **What each role can do** (read only, generated from the rules the screens actually enforce) |
| Account management, password reset and change | Forgot password, **Change password**, admin password reset |
| Session management panel | Account menu, **Devices & sessions** (see and end your own sign-ins); also in the platform **Security** tab |
| Access logs and activity history | **Audit Logs** (institution), **Audit logs** (platform) |
| Two-step sign-in (TOTP, recovery codes) | Platform **Security & MFA** |

## 2. Institution Management
| Element | Where |
|---|---|
| Registration form (name, type, accreditation) | `/register` |
| Profile view and edit | Institution **Settings & Logo** |
| Authorisation controls | Platform: approve, reject, request more information, suspend, reactivate, archive, restore |
| List with search and filter | Platform tabs per status (pending, approved, suspended, archived), each with search |
| Status indicators | Pending, approved, suspended, archived |
| Multi-institution dashboard and per-institution statistics | Platform **Overview, Institution activity** (platform-wide 30-day chart, and documents, revoked, disputed, holders, staff per institution) |
| Bulk institution export | Each platform list: **Download, Excel or CSV** |

## 3. Credential Management
| Element | Where |
|---|---|
| Credential types | Standard types (certificate, diploma, degree, training and course certificates, licence) and **Templates** for custom layouts |
| Document records and detail view | **All Credentials**, then a document: details, signature state, QR, timeline |
| Issuance status tracking | Pending approval, active, revoked, expired, disputed |
| List with search and filter | **All Credentials** |
| Bulk operations | Bulk registration, bulk approval, bulk download of stamped files |
| Credential history timeline | Document screen, **What has happened** |
| Export | Credentials list, **Excel or CSV** |

## 4. Digital Document Issuance
Generation and registration form (one by one, three steps), unique identifier generation and display, document preview (including the stamp preview), issuance confirmation, issuance history, batch issuance (bulk upload, matching to holders, preview, QR placement, download). Maker-checker: a registrar's document waits for an administrator's approval. All under **Register documents**.

## 5. Cryptographic Signing
Signing is automatic at issue (Ed25519, one key per institution), so there is no "sign" button to forget. **Account menu, Signing key** shows the algorithm, the key's state, its fingerprint, the public key, how many documents it signed and how many earlier keys are kept. Key rotation and revocation are platform administrator actions. Signature checks appear in **Verifications**.

## 6. Unique QR Code
Document screen, **QR code** panel: preview, status (active, not live yet, revoked, expired, under review), the address it opens, scan count, download, copy, **Regenerate QR image** (recorded in the document's history). Batch QR generation and placement are part of bulk registration and the bulk stamped download.

## 7. Document Verification
Public **Verify** (`/verify`): camera QR scanner, manual document-number lookup, upload of the PDF. Result page with plain-language outcome and seal, institution, date, how it was checked, share, copy link, print. Holder name masked until the one-time code or PIN is used. Verification history: **Verifications**.

## 8. Validation & Tamper Detection
Every check compares the file and the signed details; a changed file gives "This file is not the original". **Tamper check** (institution) re-checks every document and lists findings. The overview shows a **Tamper alerts** count and a donut of how checks came out.

## 9. Credential History
Issuance history (**All Credentials**), verification history (**Verifications**), lifecycle timeline (document screen), audit trail (**Audit Logs**), search and filters, date ranges, exports.

## 10. Tracking
**How it works** (status of every step), the document timeline, **Reports** (by status, type, department, day), the overview's 30-day chart.

## 11. Dashboard
Institution overview: KPI cards, line chart of issued and checked per day (hover or arrow keys, with a table view), tamper alerts, donut of check results, recent documents. Platform overview: institution and document totals, security alerts, recent verifications, institution activity.

## 12. Reporting
**Reports**: issuance, verification and audit reports for any period, with charts. The platform administrator has the same for every institution at once (**Reports** in the admin console: line chart, results donut, institutions by status, activity by institution). Download as **PDF, Excel or CSV** (the summary) or Excel or CSV (the lists). **Scheduled reports**: an administrator chooses weekly or monthly and up to ten recipients; the email carries totals only. Print or save as PDF.

## 13. Audit & Traceability
Hash-chained audit log for every issue, change, download, export, sign-in and administrator action; chain verification; daily external anchor; filters; CSV and Excel export; the platform view of everything.

## 14. System Administration
Platform **System & health**: live health of each dependency, what the watchdog found, backup status, **maintenance mode**, connected services, the security policy actually in force, and **verifier access keys**. Plus announcements, billing and plans, disputes, messages, users, security and MFA. Alerts and the incident plan are in [MONITORING.md](MONITORING.md) and [INCIDENT-PLAYBOOK.md](INCIDENT-PLAYBOOK.md).

## Where the system deliberately differs from the wording of the requirements
These are decisions, not gaps. Each can be changed if the project owner disagrees.

* **No "restore database" button.** The System screen shows whether backups are fresh and how to restore, but the restore itself is done on the server by a person following [BACKUP-RESTORE-DRILL.md](BACKUP-RESTORE-DRILL.md). A restore overwrites the registry; a browser button that can do that is a bigger risk than the convenience is worth.
* **The permission matrix is read-only.** Roles are fixed so that nobody can be granted more power than their role. An editable matrix would let a compromised administrator account widen its own access.
* **No bulk institution import.** Institutions can be exported in bulk. Creating them in bulk would skip each institution's own accreditation evidence and its own choice of password, which the application flow requires.
* **Signing is automatic, not a button.** Making it manual would only add a way to issue an unsigned document.
* **Credential types are a standard list plus templates,** not free-form type creation, so that verifiers see the same wording everywhere.
* **"Real-time" tracking** means figures that are current whenever a screen is opened (and refresh on demand), not a live push feed.
