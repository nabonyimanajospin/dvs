# Showing DDVS to somebody (about 15 minutes)

**For:** the person who presents DDVS to an institution, an evaluator or a partner.

All names here are invented. DDVS has no partner institution yet, so do not say or show that it has one. Never use the name or logo of a real school
in a demonstration without its written permission.

## Prepare, the day before

1. Use a fresh install with demo data (`SEED_DEMO_DATA=true`, never in production). An older database keeps its older demo records.
2. At the first start the backend log shows the demo passwords **once**: look for `password logged once only`. Write them down.
3. Walk through every step once. Have a PDF reader, a phone and this page ready.
4. Emails are printed in the backend window when no mail server is set. Keep that window open: the codes appear there.

| Who | Sign in with | Where |
|---|---|---|
| Institution administrator, Demo Technical College | `admin@dtc.example.com` | `/login` |
| Registrar, Demo Technical College | `registrar@dtc.example.com` | `/login` |
| Platform administrator | the `SUPER_ADMIN_EMAIL` in your settings | `/dvs-admin` |
| Holder "Aline Demo" | `aline.demo@example.com`, with the emailed code | `/student/login` |

## 1. The problem (1 minute)

"A certificate is easy to copy and change. To check one, an employer calls the school and waits. DDVS gives the answer in seconds, free, without an account."

## 2. Check a document (3 minutes)

1. Open **Verify** and type `DTC-DIP-2026-000001`. The page says "This record is genuine".
2. Point at the name: only a part is shown, for the holder's privacy.
3. Type a **wrong** name under "check the name on the paper": it does not match. Then type `Aline Demo`: it matches.
4. Say why this matters: a copied QR code on a false paper points to a real record. Comparing the name catches it.

## 3. Issue one, with two people (4 minutes)

1. Sign in as the **registrar**. Register a new document with a small PDF. It waits for approval.
2. Show that the registrar cannot approve it.
3. Sign in as the **administrator**, open the waiting documents and approve. DDVS signs it and puts a QR code on the PDF.
4. Scan the QR code with a phone. (The phone must reach the computer; otherwise open the link in a private window.)

## 4. Try to cheat (3 minutes)

1. Download the official PDF and upload it on the Verify page: "This document is genuine".
2. Change a copy (edit it, or save it again with another program) and upload that: DDVS does not confirm it, and says why.
3. As the administrator, withdraw the document. Check it again: the answer has changed at once.

## 5. The holder (2 minutes)

Sign in to the student portal as Aline Demo. Show her documents, the **Recent checks** list ("she sees when someone checks her certificate") and the languages: English, French and
Kinyarwanda.

## 6. Who did what (1 minute)

As the platform administrator, open the audit log and run the check of the chain. "Every action is recorded, and each record seals the one before it. A change in the past is noticed."

## 7. Be honest (1 minute)

Say what is proven and what is not. The dated list is [STATUS.md](STATUS.md). In particular: DDVS has not yet run with a real institution or passed an independent security test.

## If something goes wrong

* **No code arrives:** look in the backend window. * **"DDVS could not reach its server":** the backend is not running ([TROUBLESHOOTING.md](TROUBLESHOOTING.md)).
* **The number is not found:** the database is older than the present demo data; use a number from the administrator's document list.
