# Pilot plan

**For:** the owner of DDVS, and the one or two institutions that try it first. **Status:** proposal. No institution has agreed yet.

## The question to answer

Can an institution issue its real certificates with DDVS, without help, and do people who check them trust the answer?

## Who

One institution first, a second one two weeks later. Choose a small one (up to about 200 certificates in the period), with one person who wants it and a
director who agrees in writing.

Each institution names: one administrator, one registrar (two different people, because one prepares and the other approves), and one contact who can decide.

## Before it starts

- [ ] Every "Must" in [PRODUCTION_CHECKLIST.md](../PRODUCTION_CHECKLIST.md) is done
- [ ] A signed agreement: what data, who owns it, how to stop, free during the pilot
- [ ] Holders are told that their certificate can be checked online
- [ ] The institution keeps issuing its normal paper. DDVS is added; it replaces nothing yet

## The eight weeks

| Week | What happens |
|---|---|
| 1 | Training, 2 hours: sign-in with a code, one document, a batch, withdrawing, answering a dispute. Everybody issues 3 test documents, which are then withdrawn. Every document needs the holder's email or a PIN, so ask for the emails before the training |
| 2 | First 10 real certificates, with the DDVS team beside them |
| 3 to 6 | Normal use without help. The second institution starts in week 3 |
| 7 | Five outside people (employers, other schools) each check three certificates while we watch and say nothing |
| 8 | Interviews, results, decision |

## Support

One phone number and one email address, answered on working days within 2 hours. The Support button in DDVS also works. If public checking fails, the first responder
is called at any time.

**Reporting a problem:** what you did, what you saw, the document number, the time. Do not send passwords or codes. Every report gets an answer and goes on one list
that both sides can see.

## What we measure

| Question | How | Good enough |
|---|---|---|
| Is it correct? | Wrong results: a genuine document refused, or a false one accepted | **0** |
| Can staff do it alone? | Certificates issued without calling us, in weeks 3 to 6 | 9 of 10 |
| Is it faster? | Time to issue 50 certificates, against their old way (measure the old way first) | Not slower |
| Do outsiders understand it? | Of 15 watched checks, how many people say the right conclusion | 14 of 15 |
| Is it there? | Outside uptime check | 99.5% |
| Is it quick? | 95% of checks, measured on the server | Under 300 ms |
| Do codes arrive? | Emailed codes that arrive within 2 minutes | 98% |
| Would they continue? | Question to the director | Yes, and what they would pay |

## Stop at once if

* a false document is shown as genuine, or a genuine one as false, and we cannot explain it the same day;
* one institution can see another institution's data, or personal data has leaked;
* a backup cannot be restored;
* the institution asks us to stop.

Stopping means: maintenance mode on, no new documents, public checking stays on if it is safe, tell the institution the same day, and follow
[INCIDENT-PLAYBOOK.md](INCIDENT-PLAYBOOK.md).

## After the pilot

Write two pages: the numbers above, the five biggest problems, what changes, and a decision: go on, repeat, or stop. Documents issued during the pilot must stay checkable, whatever the decision.
