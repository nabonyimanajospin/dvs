# DDVS prototype: presentation guide

## Before you start (2 minutes)

1. Open a terminal in this folder and run `npm run dev`. Open the address it prints (usually http://localhost:5173).
2. Press **Ctrl + Shift + D** to switch the presenter tools on (a small badge appears bottom-left). Click **Platform**, then at the bottom **Reset to the starting state**. Do this before every rehearsal and right before the real presentation.
3. Press **Ctrl + Shift + D** again to switch the presenter tools **off**. With them off, the screens contain no sample buttons, no hints and no "demo" wording: they look like the product. Keep them off while you present, and switch them on only for the two moments marked below.
4. Everything is simulated in the browser. No internet is needed. A refresh by accident keeps your work; closing the tab clears it.
5. Use the screen at full width. Close the small announcement banner at the top if you want more room.

## The story to tell (about 8 minutes)

Say first: *"Institutions issue signed, QR-stamped credentials. Anyone can verify them in seconds. Anything changed afterwards is caught, and every step leaves a record nobody can quietly change."*

| Step | Click | What to say | What the audience sees |
|---|---|---|---|
| 1. Overview | **Platform** | "Everything we are going to see is part of one platform." | Four groups of screens: people and institutions, issue and protect, verify and detect, insight and control. |
| 2. An institution applies | **Register Institution** | "Three steps, with the accreditation evidence." | A stepper form. Submit it with any details. |
| 3. The platform reviews it | **Platform → Institution Management** | "The administrator sees the evidence and must tick four checks before approving." | The new application in the Pending list. Open it, tick the four checks, **Approve**. |
| 4. Issue a whole class | **Platform → Digital Document Issuance** | "One upload, not one by one. The system matches each certificate to the right person." | Click **Download a sample zip**, then drop that file back in. Pick the person for any file marked *Needs a choice*. Click **Add QR codes**, choose the corner and size (the page on the left shows exactly where it lands), click **Preview documents**, flip through them, then **Generate**. |
| 5. Download what you need | On the last screen | "Take all of it, or just the ones you want." | Tick or untick people. **Download selected as ZIP**, **One PDF to print**, or **Download PDF** on one row. |
| 6. A verifier checks one | **Verify** | "An employer needs nothing but the ID, the file or the QR code." | Type one of the new IDs. Result: **Verified**, with the holder's name hidden (for example "Aline M."). |
| 7. Catch a forgery | Verify → **Upload PDF** | "Now somebody edits the certificate." | *Presenter tools on:* click **Download the genuine certificate** and **Download an edited copy** under *Sample files*. Upload the genuine one: **Verified**. Upload the edited one: **Tampered**. |
| 8. Revoke and watch it spread | **Platform → Credential Management** | "A mistake is found." | Open a credential, **Revoke**, give a reason. Verify the same ID again: **Revoked**, at once. |
| 9. Tamper inside the system | **Platform → Validation & Tamper Detection** | "What if someone edits the database itself?" | *Presenter tools on:* in the dashed box choose a credential, **Alter this record**, then **Run bulk validation**. A red alert appears; **Restore from signed backup** fixes it. |
| 10. The audit trail | **Platform → Audit & Traceability** | "Every action is chained to the one before it." | **Check integrity now** shows green. *Presenter tools on:* **Presenter: edit one entry**, check again: it names the broken entry. |
| 11. The platform operator | **Platform → System Administration** | "The operator can pause issuing, keep verification online, back up and manage keys." | **Start maintenance**, then show that an institution's Issue screen warns it is paused. End maintenance afterwards. |

## Where each of the fourteen capabilities lives

You can open every one from the **Platform** page or from the side menus.

| Capability | Where it is |
|---|---|
| User & Access Management | Institution portal → Team Users (team, roles and permissions, live sessions, access history) |
| Institution Management | Platform administrator → Institutions |
| Credential Management | Institution portal → All Credentials (search, filters, types, details, revoke, reissue) |
| Digital Document Issuance | Institution portal → Bulk issuance, and Single issuance |
| Cryptographic Signing | Institution portal → Signing & Keys |
| Unique QR Code | Institution portal → QR Code Management |
| Document Verification | Public → Verify |
| Validation & Tamper Detection | Institution portal → Tamper detection |
| Credential History | Institution portal → Credential history |
| Tracking | Institution portal → Tracking |
| Dashboard | Institution portal → Overview (and Platform administrator → Overview) |
| Reporting | Institution portal → Reports |
| Audit & Traceability | Institution portal → Audit Logs (and Platform administrator → Audit Logs) |
| System Administration | Platform administrator → System Configuration |

## Good to know

- The status counters, the audit trail, the reports and the dashboards all read from the same simulated data, so what you do in one place changes the others. Show that on purpose: issue a batch, then open Overview and Reports.
- Billing is monthly only: Starter 15,000 RWF for 150 documents, Growth 30,000 for 350, Institutional 60,000 for 700. The monthly limit is firm.
- If asked where the data goes: it stays in the browser tab; nothing leaves the computer.
- If something looks odd, switch the presenter tools on and use **Reset to the starting state** on the Platform page.
- Steps 4 to 8 need nothing from the presenter tools: the scanner finds a code by itself, and the sample zip button is part of the upload screen.
