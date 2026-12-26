# What personal data DDVS keeps, where, and for how long

**Status: PROPOSAL, 2026-12-27.** Nothing in the "proposed" column is switched on. The periods need a decision by the owner
and a check by a lawyer or the national data-protection authority (NCSA). The storage places below were read from the
code (`dvs-backend/app/models/`), not from memory.

**Two rules that no clean-up may ever break**

1. An issued document (its record, signature, signed snapshot and stamped PDF) is never deleted by age. It must still verify in 20 years.
2. The audit log is never deleted or edited. Each entry is chained to the one before it, so removing one breaks the proof for all.

## 1. The list

| Personal data | Where | Today | Proposed |
|---|---|---|---|
| Issued document: holder name, holder email, document type, department, year, grade, course results | `documents`, and inside its signed `credential_snapshot` | Kept | **Kept for good.** Needed to verify the document |
| Stamped PDF, and the original file where one was uploaded | File storage | Kept | **Kept for good** |
| Holder register: name, number, national ID, date of birth, email, phone, programme | `students` | Kept | While the institution uses DDVS. Remove national ID and date of birth on request if no longer needed; the signed document does not change |
| Course results | `academic_records` | Kept | Same as the holder register |
| Uploaded batch files and the text read from them | `batch_files` and file storage | Files that were never registered are deleted when the draft ends (14 days) | Keep this rule |
| Batch lists: names, numbers, emails, grades | `batch_recipients`, `batch_items` | Kept after the batch is finished | Delete **12 months** after the batch is finished or cancelled; keep the counts |
| Staff accounts: email, password (hashed), sign-in protection | `users` | Deactivated accounts are kept | Kept, because the audit log refers to them. Erase the two-step secret when the account is removed |
| Applicants: name, role, phone, email, address, accreditation file | `institutions` and file storage | Rejected application: the record is deleted, the **accreditation file is not** (see section 3) | Delete both on rejection |
| Sessions: internet address, browser | `refresh_sessions` | Kept after they end | Delete **30 days** after they end |
| Signed-out tokens | `revoked_tokens` | Kept after they expire | Delete **1 day** after they expire (they no longer work then) |
| Password reset links (hashed) | `password_reset_tokens` | Kept after they expire | Delete **7 days** after they expire |
| Emails: address, subject, text | `email_outbox` | Kept after sending. Codes, PINs, passwords and reset links are never stored here | Delete **90 days** after sending; failed ones 90 days after the last try |
| Checks of a document: document number, result, time, internet address, browser | `verification_logs` | Kept | Keep the check; erase the **internet address and browser after 12 months** |
| Support messages | `support_messages`, `support_replies` | Kept | Delete **24 months** after the last reply |
| Audit log: who did what, and some email addresses | `audit_logs` | Kept | **Kept for good** |
| Payments: payer name, reference, note | `institutions`, `billing_records` | Kept | As long as tax law requires. **The owner must confirm the period** with an accountant |
| Report recipients | `report_schedules` | Kept until deleted | Keep this rule |
| Server logs | Docker on the server | 5 files of 10 MB for each service, then overwritten | Keep this rule |
| Backups | Server and backup storage | Server: 7 days. Storage: 35 days daily, set by the owner (see `BACKUP-RESTORE-DRILL.md`) | Keep this rule. Deleted data also disappears from backups after that time |
| Error reports | Sentry, only if `SENTRY_DSN` is set | Local variables are never sent | Choose 30 days in Sentry's own settings |

In the visitor's browser: sign-in cookies, the language, notices already closed, whether the menu is pinned, and the list of documents checked recently.

## 2. Clean-up job to add after approval

One daily job, beside the existing ones in `app/services/scheduler.py`:

* deletes in small groups: ended sessions, expired sign-out tokens, expired reset links, old sent emails;
* later, as separate decisions: old batch lists, and the internet address and browser in old checks;
* writes one audit entry with the **numbers** deleted, never the content;
* first runs for a week in "count only" mode, so that the owner sees what would go;
* has tests proving that documents, stamped PDFs and audit entries are never touched.

The deletions cannot be undone, except from a backup. That is why this waits for a yes.

## 3. A gap found while writing this

When an application is rejected, its database record is deleted but the uploaded accreditation file stays in storage. After that
nothing points to the file. Proposed: delete it at the same moment. It is a small change, but it deletes a file
that may be wanted if the applicant complains, so it also waits for the owner.

## 4. When a person asks

* **"What do you hold about me?"** The institution that issued the document answers; DDVS stores it on its behalf.
* **"This is wrong."** The institution corrects the register, withdraws the document and issues a new one. An issued document is never edited in silence.
* **"Delete me."** Contact details can be removed from the register. The issued document stays, because other people rely on it. A lawyer must confirm this position under Rwandan law.

## 5. Decisions needed from the owner

1. Are the periods in section 1 accepted, or changed?
2. May the daily clean-up be built and run in "count only" mode?
3. May the accreditation file of a rejected application be deleted at once?
4. How long must payment records be kept?
