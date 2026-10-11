# DDVS clickable prototype

A front-end-only prototype of the Digital Document Verification System. It shows **how the finished system should look and behave**, with every screen working against simulated data held in the browser. There is no server and no database: nothing leaves the computer.

It is also the **design reference** for the production system in `dvs-frontend/` and `dvs-backend/`. Where the prototype does something better than the production system today, `docs/guider.md` (section 15) lists it as something to port.

## Run it

```
cd prototype
npm install          # once, needs internet
npm run dev          # then open the address it prints
```

For a faster, steadier copy (good for presenting offline):

```
npm run build
npm run preview      # works only after "build"; open the address it prints
```

`PRESENTATION-GUIDE.md` has an eight-minute walkthrough. `HOW_TO_RUN.md` is the short version of this section.

## What it contains

Three areas share one simulated platform:

| Area | Who | Where to start |
|---|---|---|
| **Public** | Employers, holders, applicants | Home, Verify, Institutions, How it works, Platform, Register institution |
| **Institution portal** | Institution administrators, registrars, auditors | Overview, Bulk issuance, All Credentials, Student register, Team Users |
| **Platform administration** | The people who run DDVS | Overview, Institutions, Users, Payments and trials, Disputes, Announcements, Messages, Audit, Security, System |

The **Platform** page (top menu) lists the fourteen capabilities of the system by name, grouped into four families. Each card opens the working screen:

| Capability | Screen |
|---|---|
| User & Access Management | Institution: Team Users (team, roles and permissions, live sessions, access history). Platform: All Users |
| Institution Management | Platform: Institutions (apply, evidence, approve, suspend, archive, add, edit) |
| Credential Management | Institution: All Credentials (search, filters, types, detail, revoke, reissue) |
| Digital Document Issuance | Institution: Bulk issuance and Single issuance |
| Cryptographic Signing | Institution: Signing & Keys |
| Unique QR Code | Institution: QR Code Management |
| Document Verification | Public: Verify (by ID, uploaded file, or QR scan) |
| Validation & Tamper Detection | Institution: Tamper detection |
| Credential History | Institution: Credential history |
| Tracking | Institution: Tracking |
| Dashboard | Institution Overview and Platform Overview |
| Reporting | Institution: Reports |
| Audit & Traceability | Institution and Platform: Audit Logs |
| System Administration | Platform: System Configuration, Security & MFA |

## How the simulation works

`src/data/platformStore.ts` is the heart. It holds the whole demo platform in memory: credentials, people, institutions, payments, disputes, messages, announcements, signing keys, sessions, the audit trail and the security settings. Every screen reads from it and writes to it, so an action in one place shows up everywhere else (issue a class, then watch the register, QR codes, tracking, dashboard, reports and audit trail change).

- **Real checks, simulated storage.** Document fingerprints are real SHA-256 (`src/lib/sha256.ts`). Uploading the genuine PDF verifies; uploading an edited copy is caught as *Tampered*. The audit trail is a real hash chain, and the integrity check recomputes it.
- **The QR code is drawn into the PDF** at the position and size chosen (`src/lib/printPdf.ts`). The on-screen preview (`src/components/PaperPreview.tsx`) uses the same numbers, so the preview matches the printed page.
- **State survives a refresh** (it lives in `sessionStorage`) and is cleared when the tab closes. `Platform → Reset` (visible with presenter tools on) returns to the starting state.
- **Other small stores:** `registerStore.ts` (the student register), `planStore.ts` (plans and prices), `issuedStore.ts` (what holders see), `lookupStore.ts` (the last verification result).

### Presenter tools

A few helpers exist only so a demonstration can show things that normally take time or an attacker (alter a stored record, edit an audit entry, download sample files, reset). They are hidden by default so the screens look like the product. **Ctrl + Shift + D** switches them on and off (a small badge shows when they are on). `?presenter` in the address also switches them on.

## Folder map

```
src/
  App.tsx                 page switching and the presenter switch
  components/             ui.tsx (shared kit), layouts.tsx (menus), PaperPreview.tsx
  data/                   platformStore.ts and the smaller stores, mock seeds
  lib/                    sha256, qrCells, printPdf (PDF writer), textMatch (matching), zipPdfs
  pages/
    public/               home, verify, result, institutions, how it works, register
    auth/                 institution, admin and holder sign-in
    institution/          the institution portal
    admin/                platform administration
    holder/               what a student sees
    ModulesPage.tsx       the "Platform" overview page
```

## Behaviours worth knowing (and copying)

- **Bulk issuing is five steps with a progress bar:** Upload, Match people, Add QR codes, Preview, Download. Nothing is issued until Generate.
- **Matching:** certificates are matched to people on the student register. Anything doubtful is marked *Needs a choice*; each row offers **Choose person**, **Leave out** and **Same for many**; **Put back** returns a file; **Leave out the N unmatched** clears the rest at once.
- **One certificate for many people:** *Same for many* creates one document per person ticked, each with its own ID, signature and QR code.
- **QR step:** choose one of four corners and a size; the page on the left shows exactly where it lands.
- **Download:** tick the documents wanted; get a ZIP of separate PDFs, one PDF to print (sorted by name), or a single file.
- **Full CRUD** for team users, platform users, the student register and institutions, with validation (names, emails, IDs), protection of the last administrator, confirmation for removals, and an audit entry for every change.
- **Plans** are monthly only (Starter 15,000 RWF / 150 documents, Growth 30,000 / 350, Institutional 60,000 / 700). The monthly limit is firm. The platform administrator edits plans and changes an institution's plan.
- **Maintenance mode** pauses issuing for every institution while verification stays online.

## What is simulated and what is not

Simulated: sign-in, email, payments, the camera (the scanner finds the latest issued certificate by itself), storage, signing keys, backups, and the time-based jobs. Real in the browser: fingerprints, the QR drawing, PDF writing, ZIP building, the audit chain, matching and all the validation.

## Known limits

- It is a demonstration: refreshing keeps state, closing the tab resets it, and there is one institution (KLI) signed in at a time.
- The PDFs it writes are simple (text and a QR pattern), not full certificate designs.
- `LoginPage.tsx` carries three older TypeScript warnings that do not affect the build.
