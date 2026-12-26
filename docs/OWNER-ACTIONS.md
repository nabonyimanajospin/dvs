# What only the owner can do

**For:** the owner of DDVS. Everything here needs your decision, your money, your signature or a real person. Nothing in it was filled in for you.
Order matters: the top of each list blocks the rest.

## 1. To go online

| # | Action | Notes |
|---|---|---|
| 1 | Choose and buy the **domain** | It is printed inside every QR code. Changing it later breaks papers already printed |
| 2 | Rent a **server** and set up its **DNS** | At least 4 GB of memory. [DEPLOYMENT.md](../DEPLOYMENT.md), sections 2 and 3 |
| 3 | Open an **email service** account and verify the domain | Codes and approvals do not arrive without it |
| 4 | Open a **storage** account: one bucket for documents, one for backups | The backup bucket with Object Lock |
| 5 | Choose **who receives alerts** and who can repair the server at night | Fill in the table in [INCIDENT-PLAYBOOK.md](INCIDENT-PLAYBOOK.md) |

## 2. Legal and privacy

| # | Action | Notes |
|---|---|---|
| 6 | Ask the **National Cyber Security Authority (NCSA)** or a lawyer what the data-protection law (No. 058/2021) requires of you | Registration, where data may be stored, contracts with institutions, how fast a leak must be reported |
| 7 | Have a **lawyer** read `/privacy` and `/terms` | They are drafts and say so. The company name, address and contact are still placeholders |
| 8 | Decide the periods in [DATA-RETENTION.md](DATA-RETENTION.md) | Four questions at its end |
| 9 | Decide: what may a stranger see when a document has **no holder email and no PIN**? | Today, anyone who has the document number then sees the full name, grades and PDF. The privacy page says so. Safer choice: require an email or a PIN for new documents |
| 10 | Decide: may holders receive the **internet address** of people who checked them? | The API sends it, the screen does not show it. Recommended: remove it |

## 3. To take payments

| # | Action | Notes |
|---|---|---|
| 11 | Give the real **company name, TIN, MoMo number and bank account** | Placeholders until then, and invoices stay off |
| 12 | Ask an **accountant**: is the DDVS invoice enough, or is an official EBM invoice needed? And how long must payment records be kept? | |
| 13 | Approve or change [BILLING-SOURCE-OF-TRUTH.md](BILLING-SOURCE-OF-TRUTH.md) | Recommended after the pilot |
| 14 | Card payments: find a processor that accepts Rwandan companies | The Stripe code is tested with stand-ins only, never with a real key |

## 4. Trust and quality

| # | Action | Notes |
|---|---|---|
| 15 | A **native speaker** reads the Kinyarwanda pages | Register, sign-in, password, student portal, privacy, terms. They were written without a native review |
| 16 | Pay for an **independent security test** | Before many institutions join |
| 17 | Find one or two institutions for the **pilot** | [PILOT-PLAN.md](PILOT-PLAN.md) |
| 18 | Decide if the code repository is **public or private** | It lists known weaknesses. If it stays public, move those lists out |
| 19 | Review and merge the branch `feature/production-readiness` | Nothing was pushed or merged for you |
