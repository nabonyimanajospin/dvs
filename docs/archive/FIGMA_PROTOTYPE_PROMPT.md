# DDVS — desktop Figma AI prototype brief

Use this with Figma AI or Figma Make. Copy the **Master prompt** section below into a new project. It describes the actual DDVS application, then asks for a clearer, more polished interface. It does not assume the AI can read this repository.

If the AI cannot finish the whole product in one generation, use the follow-up prompts at the end in order. Keep the same design file, components and visual style across generations.

## Master prompt — copy from here

You are designing a high-quality, interactive desktop web application prototype for **DDVS — Digital Document Verification System**.

DDVS is an existing product for institutions in Rwanda to issue and manage trustworthy digital credentials, and for employers, agencies and the public to verify them. I need a beautiful, practical redesign that keeps this product's identity, information structure and real workflows. Build an application that looks coherent across every screen and is pleasant to use on a PC.

Create the actual screens and connect them into a clickable prototype. A mood board, a single landing page, or disconnected dashboard pictures is not enough. Use editable components and reusable layouts. If using Figma Make, implement the interactions with consistent mock data and local prototype state. Real authentication, payment collection and email delivery are outside this prototype.

### 1. Product identity and design direction

The product should feel dependable, clear and established: a modern institutional service for managing valuable credentials. The visual character should balance a professional administrative interface with a welcoming public verification experience.

Preserve the DDVS name. Use a simple DDVS wordmark with a restrained document/check symbol if a logo asset is unavailable. Institution logos are separate from the platform logo. Do not invent government endorsements, accreditations or official partner badges.

Use the existing blue identity as the foundation:

- Primary blue: `#0A5FA3`.
- Strong blue for primary emphasis: `#0B6DB7`.
- Dark navy headings: `#082F4D`.
- Ink text: `#0C1B2A`.
- Page background: `#F4F6F8`.
- Surface background: white.
- Light blue selected surfaces: `#EEF8FF`.
- Neutral borders: `#D7DEE7`.
- Semantic green for successful verification, amber for attention/pending, red for rejected/revoked/error, and neutral gray for inactive states. Pair every color with a readable label and icon.

Use **Source Sans 3** for the application interface, falling back to Inter if unavailable. Source Serif 4 may be used selectively in the public hero to echo the current brand. Keep tables, forms, navigation and operational dashboard headings in the clear sans-serif family. Use 14–16 px body text and readable secondary labels. Avoid tiny uppercase text as the main navigation or data label treatment.

Create a light theme first. Use a consistent 8 px spacing system, 8–12 px control/card radii, subtle borders and restrained shadows. Give content breathing room while keeping data tables efficient. Choose one consistent outlined icon family. Avoid excessive gradients, glass effects, floating decorations, random bright colors, or a separate card around every small piece of text.

### 2. Desktop layout and reusable structure

Design primarily at **1440 × 1024** and demonstrate that the layout works at **1366 × 768** and **1920 × 1080**. These are viewport sizes; long pages should scroll naturally. Use Auto Layout and constraints instead of flattening the page into a screenshot.

For authenticated workspaces:

- Persistent left navigation, approximately 240–256 px wide.
- A stable top bar approximately 64 px high with the institution/workspace identity, search where appropriate, and a user menu showing the current role.
- Content padding around 24–32 px; clear page title, concise description, and one obvious primary action.
- Breadcrumbs on detail screens. Keep search, filters, result counts and pagination in predictable positions.
- Tables with readable 48–56 px rows, aligned columns, clear headers and right-aligned numeric values. Keep row actions discoverable; use an overflow menu for secondary actions.
- Detail drawers for quick inspection, full pages for substantial records, and modals only for short focused tasks or confirmations.
- A persistent location for support and account settings. Announcements should occupy a compact notice area, not overwhelm the dashboard.

The current product has institution sidebar navigation and a super-admin console with a grouped sidebar: Workspace, Institutions, Operations and Platform. Preserve the modules listed below and this distinction between institution and platform workspaces. Keep Pending / Approved / Suspended easy to switch between within institution management. Use a compact section selector at narrow widths instead of clipping a long navigation row.

Keep the public website shell separate: a compact top navigation and a centered content width around 1200 px. Public pages should not show the staff sidebar.

### 3. Four experiences and role boundaries

**Public visitor:** can verify a credential without an account, browse approved institutions, read how trust works, or apply as an institution.

**Institution staff:**

- Institution administrator: manages their institution's holders, documents, approvals, team users, settings/logo, billing and support.
- Registrar: manages holders and submits documents; their submissions wait for another authorized administrator's approval. They do not control billing, institutional settings, team administration or approval.
- Auditor: sees permitted overview/document/audit information in a read-only workspace, without issuance, approval or administrative actions.

**Super administrator:** manages platform-wide institution approval and lifecycle, documents, users, disputes, payments/trials, announcements, support, audit and security. This is visibly a platform workspace, not an institution dashboard with a few extra buttons.

**Student or credential holder:** signs in with an email verification code and sees only their own documents. "Holder" may mean Student, Participant, Member or another institution-configured label.

Show the current workspace and role at all times. Prototype role selection may be available on a clearly labeled demo-start screen; it must not look like a production control that grants permissions.

### 4. Product map — preserve these sections

Public: Home, Verify, Verification Result, Approved Institutions, Trust / How it Works, Register Institution.

Access: Institution Login, Admin Login, Forgot Password, Reset Password, MFA Verification, Required Password Change, Terms Acceptance, Holder Email-Code Login.

Institution workspace: Overview; All Credentials; Upload & Secure; Bulk Upload; Pending Approvals; Holders; Holder Detail / Academic Records; Document Templates and Generation; Verifications; Audit Logs; Team Users; Settings & Logo; Plan & Billing; Support; Change Password.

Platform administration: Overview; Institutions with Pending / Approved / Suspended views; Institution Detail; Global Documents; Disputes; All Users; Create Institution User; Payment & Trial Administration; Announcements; Institution Messages; Audit Logs; Security & MFA.

Holder workspace: My Documents, Document Details, permitted Download / Verify actions, and Sign Out.

### 5. Public website and verification

**Home:** confident but concise headline such as "Credentials you can trust. Verification anyone can use." Primary action: "Verify a document". Secondary action: "Register your institution". Include a compact three-step explanation: approved institution joins, document is secured, anyone verifies it. Include the types of credentials supported, an approved-institutions preview and a simple footer. Use document/QR visuals rather than generic office stock photography. All sample statistics must be clearly illustrative.

**Verify:** put the document ID input and action at the center of the experience. Provide a clearly labeled alternative to verify an uploaded PDF. Explain the expected ID format with a sample. Do not require login for the basic authenticity result.

**Verification result:** show the result immediately, then the issuer, document type, holder information permitted for public display, document ID, relevant dates and a short explanation. Provide separate states for Verified, Pending Approval / Not Yet Issued, Revoked, Expired, Disputed, Tampered and Not Found. A pending document must not appear valid. A changed uploaded file must not receive a green verified verdict.

Make the result card easy to read, copy/share and print. Where additional evidence is restricted, show a clear email-code unlock flow. Do not expose national IDs, private academic records or other protected fields in the initial public result. Public PDF availability follows the institution's setting.

**Institution registration:** use a guided form for institution name/code, official email, registration number, phone, website/address, applicant name/role and account setup. The success state says the application is awaiting review; it does not open issuance immediately.

### 6. Login and recovery — make this especially clear

Create visually related Institution Login and System Administration login screens. Use a clean focused form with email, password visibility toggle, Sign In, Forgot Password and a clear route to the other relevant portal. Avoid a cluttered split-screen with irrelevant marketing text. The administrative entry should feel appropriately distinct without being intimidating.

Show these interaction states:

1. Normal email/password entry with autofill-friendly labels.
2. Signing in with the button disabled and a clear progress label.
3. Incorrect credentials with an inline explanation that preserves the email.
4. MFA requested: authenticator code or recovery code, Verify and Sign In, and Back to Sign In.
5. Required password change after an administrator reset, with current temporary password, new password and confirmation.
6. Terms acceptance for a new institution admin.
7. Session renewal/loading without a sudden redirect or blank page.
8. Temporary connection failure: "We could not check your session" with a visible retry action; do not falsely say the password is wrong.
9. Confirmed expired session: clear sign-in prompt and return to the intended screen after successful login.

Google sign-in can be shown as a configured alternative. Do not make an unavailable external sign-in method appear functional in the prototype's default path.

### 7. Institution overview and credential workflow

**Overview:** use a clear institution heading and short operational summary. Show total credentials, pending approvals, recent verifications and revocations with consistent definitions. Add recent activity, a useful verification trend, and a short onboarding checklist when applicable: add logo, add first holder, issue first credential. Include a compact trial/access notice and one primary "Upload & Secure" action. Avoid decorative charts with no operational purpose.

**All Credentials:** searchable table with document ID, holder, credential type, department/program, issue year/date, status and actions. Filters include status and type. Clicking a row opens a record detail view with metadata, issuer, PDF preview when available, signature/verification summary, history and permission-appropriate actions.

**Upload & Secure:** a three-step wizard:

1. Select or add a holder.
2. Enter credential details: type, department/program, issue year, grade/class where relevant, evidence type and optional expiry.
3. Upload the source PDF, review the summary and QR placement, then submit.

Preserve input between steps. Show file type/size validation, clear field errors, upload progress and a review summary. For a registrar the final action is "Submit for approval" and the success state is Pending Approval. An authorized institution administrator can follow the permitted direct-issuance path. Explain the difference in plain language.

**Pending Approvals:** show a queue, selected credential preview, applicant/submitter identity and an approval checklist. Approved records become active and verifiable. Respect maker-checker separation; a user cannot approve their own restricted submission. Show rejection/revocation only where supported, with a required reason and clear effect.

**Bulk Upload:** show CSV template download, CSV/PDF upload, validation preview, row-level errors, valid-row counts and a completion report. Do not use a single success message when some rows failed.

**Holders:** searchable directory, add/edit form and holder workspace. The workspace contains profile, academic/evidence records and issued credentials. Use one consistent sample holder across the directory, credential wizard and verification result.

**Templates:** library, PDF template preview, field placement/configuration, CSV mapping, generation review and results. Treat this as another entry into the same credential workflow.

### 8. Billing — communicate the real state accurately

This system uses **Rwandan francs (RWF)** and supports manually verified mobile-money/bank payments. Do not present every plan as a credit-card subscription or promise automatic charging.

Design the billing page in this order:

1. Current access status and active plan.
2. Trial/plan usage and dates, with a clear explanation of what remains available.
3. Pending payment notice or rejection feedback when relevant.
4. Plan comparison and monthly/annual selection.
5. Payment instructions and reporting flow.
6. Billing history/receipts and contact support.

The current trial is **90 days or 150 documents, whichever is reached first**. Once restricted, new issuance may be blocked while verification of already-issued documents remains available. A paused trial is different from an expired trial. Complimentary access is different from money received.

Use these **illustrative catalog values**, editable in the prototype:

| Plan | Monthly | Annual | Monthly document allowance |
|---|---:|---:|---:|
| Starter | 15,000 RWF | 150,000 RWF | 100 |
| Growth | 50,000 RWF | 500,000 RWF | 500 |
| Institutional | 225,000 RWF | 2,250,000 RWF | 3,000 |

Plan values must remain consistent on the comparison cards, selected-plan summary, payment form and admin review. Avoid promising automatic overage billing; that policy needs further implementation review.

Prototype this sequence: choose plan and interval → review amount and configured payment details → enter transaction reference, payer name and optional note → submit payment notice → display "Payment awaiting verification" → administrator confirms → show paid plan and finite period. Confirmation of the same receipt must not add another period. A rejected claim shows its reason and a clear next step.

Use obvious demo placeholders such as "Demo payment destination" rather than an actual-looking phone/account number. When payment details are unavailable, show "Contact support for payment instructions" and disable the payment-report path that depends on them.

Create variants for active trial, paused trial, expired trial, pending claim, rejected claim, active paid plan, approaching expiry, complimentary grant and expired grant. A pending payment claim must not be displayed as "Paid". Preserve remaining paid time in the renewal example.

### 9. Platform administration

**Admin Overview:** platform institutions, pending applications, document activity, disputed records and payment claims needing review. Prioritize actionable queues over decorative metrics.

**Institutions:** Pending / Approved / Suspended views with search, status, registration/contact summary and a clear View Details link. Institution detail includes profile, contacts, account state, terms/key readiness, users, document counts and billing summary.

Institution approval has the existing four checks: registration number, independently verified phone contact, public web presence and official email domain. Include verification notes. Model Approve, Request More Information, Reject, Suspend, Reactivate and protected archival/deletion actions with reasons and consequence-specific confirmations.

**Support view:** the institution detail has a required support reason, then an explicitly read-only snapshot of billing, access blockers, enabled sections and recent documents. Keep the platform admin identity visible. Include Close Support View. Do not imply that it changes identity or allows silent writes as institution staff.

**Global Documents:** filters by institution, status and type; detail/verification access; revoke with required reason; force-approve only an eligible pending document with required reason. Show the issuer and scope clearly before a platform-wide action.

**Users:** searchable platform directory, role/institution/active status, enable/disable actions, and reset-password dialog. Explain that old sessions end and the institution user must choose a new password. A separate Create Institution User form selects institution and permitted role.

**Payments & Trials:** pending claims queue plus institution billing table. Show institution, requested plan/interval, reference, payer, date and expected amount. Include Confirm Payment and Reject with Reason. Trial pause/resume/extension controls appear for eligible trials, not as paid-subscription controls.

**Disputes:** review the document, reason, relevant evidence and history, then resolve with a clear outcome.

**Announcements:** title, message and optional expiry, preview and publish confirmation, list with Published / Expired / Withdrawn status, and Withdraw action. A published notice appears in the institution dashboard prototype. Treat it as an in-app announcement, not an automatically sent email.

**Messages:** institution inbox/list plus selected-message detail, unread indicators and a clear response/contact action. Do not fabricate an implemented in-app chat conversation if the demo only opens a contact action.

**Audit:** actor, role, action, target, time and filterable history, CSV export and integrity-check status. Keep technical audit details inside this expert screen, not in ordinary user-facing forms.

**Security & MFA:** account MFA setup, authenticator confirmation/recovery-code presentation, disable confirmation, and a platform security-signal list. Recovery codes should use safe example placeholders.

### 10. Holder portal

Create email entry → verification-code entry → My Documents. Include resend cooldown, wrong/expired-code feedback and a change-email/back action.

My Documents uses a simple searchable list or restrained cards with issuer, credential title/type, date, status, View Details and permitted Download. The holder never sees institution billing, platform administration or other holders' records.

### 11. Reusable component system and states

Create a dedicated Foundations / Components area with semantic color variables, type styles, spacing, radii and these reusable components:

- Public header, institution sidebar, admin sidebar, top bar, breadcrumbs and user menu.
- Primary/secondary/danger buttons with default, hover, focus, loading and disabled states.
- Text/password/code fields, selects, search, checkboxes, radio controls, upload dropzone and validation messages.
- Table header/row, sortable column, pagination, filter toolbar and row-action menu.
- Credential-status badges and separate billing-status badges. Do not reuse "Verified" to mean "Paid" or "Institution Approved".
- Summary metric, chart panel, activity item and compact announcement.
- Modal, confirmation dialog, detail drawer, tabs, stepper and toast.
- Empty, loading/skeleton, error/retry and permission-restricted states.

Use Auto Layout, meaningful layer names, components/variants and consistent tokens. Keep text editable. Avoid invisible click targets or detached controls that work only on one frame.

### 12. Prototype flows that must work

Connect these complete journeys with realistic outcomes:

1. Public home → verify sample ID → verified result → printable/shareable result.
2. Institution login → MFA if required → terms/password gate if applicable → overview.
3. Registrar selects holder → uploads credential → pending approval → administrator reviews → active record → public verified result.
4. Admin revokes that record with a reason → its public result becomes Revoked.
5. Trial warning → billing → choose plan/interval → submit demo payment claim → admin confirms → institution sees active paid access.
6. Institution application → admin checklist → approval → approved-institution detail.
7. Super admin resets a staff password → staff sees mandatory password change.
8. Admin publishes announcement → institution sees it → admin withdraws → notice disappears.
9. Admin enters support reason → opens read-only institution snapshot → closes it.
10. Holder requests email code → signs in → opens their credential.

Maintain the same IDs, holder names, document status and payment reference across connected frames. Use fictional institutions and people: for example, **Kigali Learning Institute (KLI)**, holder **Aline Mukamana**, registrar **Eric Niyonzima**, and document **KLI-CRT-2026-001204**. Use `example.test` email addresses. Label all data as demonstration content. Simulate success, pending and failure states without making external requests or collecting money.

Use restrained 150–250 ms transitions for dialogs, drawers and steps. Focus should move into dialogs and return to the trigger. Show visible keyboard focus and readable contrast. Ensure tables and forms remain usable at a 1366 px desktop width. Do not rely on hover alone to reveal essential actions.

### 13. Deliverables and generation order

Organize the file into: **00 Foundations, 01 Public, 02 Access, 03 Institution, 04 Administration, 05 Holder, 06 Prototype Journeys**.

First complete the design system and a connected core set: Home; Verify and Result; Institution Login; Admin Login/MFA; Institution Overview; All Credentials and Detail; three-step Upload; Pending Approval; Billing and Payment Notice; Admin Overview; Institution Review/Detail; Admin Payment Queue; Users/Reset; Announcements; Holder Login/My Documents. Use component variants for alternate states instead of unrelated visual redesigns.

Then complete Holders/Academic Records, Bulk Upload, Templates, Settings/Logo, Audit, Disputes, Support Messages and Security. Keep these routes represented in navigation while expanding them; every finished navigation item must lead somewhere meaningful.

Provide a start frame for each role and a small journey index so I can present the prototype on a PC. Include short design annotations for permission changes, billing transitions, verification states and proposed features that still need backend work. Keep developer explanations off the actual customer-facing screens.

Before finishing, inspect for inconsistent spacing, unreadable text, mismatched component styles, dead-end links, clipped tables, confusing status labels, duplicate primary actions and unrealistic success states. The final result should look like one cohesive DDVS product, with substantially better visual hierarchy and navigation while preserving the functionality and structure above.

## End of master prompt

## Follow-up prompts for staged generation

### A. If the first generation is too broad

> Keep the DDVS brief and design tokens. Finish only the foundations, public verification, login/MFA, institution overview and credential workflow first. Make these screens detailed, consistent and fully connected. Preserve navigation placeholders for the remaining modules without claiming they are finished. Then list which modules remain.

### B. Improve the visual quality without changing the product

> Refine the existing DDVS screens for desktop. Keep all workflows and labels. Improve typography hierarchy, table readability, page spacing, alignment, sidebar grouping, form widths and action placement. Reuse the same components. Reduce decorative cards and visual noise. Show a polished 1440 px version and a usable 1366 px version. Do not replace the design with a different color palette or a generic dashboard.

### C. Complete the institution and billing experience

> Extend the current DDVS file with Holders/Academic Records, Bulk Upload, Templates, Settings/Logo and the complete billing journey from the brief. Connect these to the existing sidebar. Preserve the same fictional records and component system. Make trial, pending payment, rejection, paid access and complimentary access visually distinct and logically correct.

### D. Complete platform administration

> Extend the current DDVS file with all administration modules in the master brief. Keep the platform identity and role visible. Complete institution review/checklist, detail/support snapshot, global document actions, user reset, payments/trials, announcements, disputes, audit and security. Wire the effect of admin actions into the related institution/public prototype states. Require reasons and meaningful confirmation for sensitive actions.

### E. Final consistency and interaction review

> Review every DDVS desktop screen and prototype connection. Fix dead links, inconsistent status labels, clipped tables, missing error/loading/empty states, inaccessible dialogs and role-inappropriate controls. Demonstrate each of the ten journeys from the brief using consistent mock data. Distinguish current functionality from proposed work. Provide a clean presentation start page with role-based entry points.

## Repository references for future implementation

This prompt was grounded in the current route map, `dvs-frontend/lib/permissions.ts`, `dvs-frontend/tailwind.config.ts`, admin/institution components, billing configuration and this session's changes. Figma AI does not need these files to follow the master prompt.

Use [SYSTEM_IMPROVEMENT_PLAN.md](SYSTEM_IMPROVEMENT_PLAN.md) for the implementation order. A Figma prototype demonstrates intended experience; it does not establish that authentication, payment processing, credential verification or backend permissions are very production-ready.
