# DDVS Holder Identity & Email Reassignment Policy (R05)

## 1. Overview & Policy Statement

In DDVS, document holders (students and graduates) authenticate to the Student Portal using one-time password (OTP) verification bound to their verified email address. 

To prevent identity hijacking and privilege escalation:
1. **JWT Sub Immutability**: When an access token is issued, the holder identity is frozen in the JWT `sub` claim (`student:<email>` or `holder:<email>`).
2. **No Live Live-Rebinding**: The authentication layer (`get_current_student_email` in `deps.py`) reads exclusively from the signed JWT claims and never dynamically queries or rebinds identity to an updated email in the database.
3. **Email Reassignment Lifecycle**:
   - If an institution administrator or registrar changes a student's email address on their record, existing tokens issued for the prior email address will **not** grant access to documents or records under the new email.
   - The holder **must** request a new OTP to the newly assigned email address to obtain a new session token.
   - The holder's prior token will cease to see any documents that have been re-assigned to the new email address.

---

## 2. Security Guarantees

| Scenario | Behavior | Guarantee |
| :--- | :--- | :--- |
| Holder logged in with `old@test.ac.rw`, admin updates student email to `new@test.ac.rw` | Old session continues to query `holder_email == old@test.ac.rw`. Since the student record no longer has `old@test.ac.rw`, the query returns empty or unlinked documents only. | No unauthorized access to new identity. |
| Malicious actor requests OTP for former student email | OTP sent to former inbox; cannot view documents if registrar migrated holder email. | Isolation between email owners. |
| Holder attempts to spoof email in headers | Header email is ignored; identity is resolved strictly from cryptographic JWT `sub` signature. | Anti-tamper protection. |

---

## 3. Future Schema Specification: Invariant `holder_id`

In the next schema iteration (DDVS v2.1+), holder identity will be decoupled from contact email addresses through an invariant GUID:

### Proposed Schema Changes:
```sql
-- Add immutable holder UUID
ALTER TABLE students ADD COLUMN holder_id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX uq_students_institution_holder_id ON students (institution_id, holder_id);

-- Reference holder_id on documents
ALTER TABLE documents ADD COLUMN holder_id UUID NULL REFERENCES students(id);
CREATE INDEX ix_documents_holder_id ON documents (holder_id);
```

### Migration Plan:
1. Backfill `holder_id` for all existing `Student` rows.
2. Link `documents.holder_id = students.id` where matching student exists.
3. Update JWT sub claim from `student:<email>` to `holder:<holder_id>`.
4. Allow holders to update contact email without invalidating their persistent credential vault.
