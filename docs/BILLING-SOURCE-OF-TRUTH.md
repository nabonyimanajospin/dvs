# One answer to "has this institution paid?"

**Status: PROPOSAL, 2026-12-27. Not built.** It answers item 14 in `KNOWN_ISSUES.md` and waits for the owner's approval.

## The problem

Two places hold the answer today:

| Place | Fields | Asked by |
|---|---|---|
| `institutions` | `billing_status`, `paid_status`, `selected_tier`, `trial_*`, `docs_issued_count` | `trial_service.check_issuance_permitted` |
| `institution_subscriptions` + `subscription_plans` | plan, status, period, free grant, carried documents | `billing_service.assert_can_issue_document` |

The code keeps them equal, and tests prove it. But every new billing feature must remember to change both. If one is forgotten,
an institution that paid may be blocked, or one that did not pay may continue.

## The proposal

**The subscription becomes the only answer.** A free trial becomes a subscription too, on a plan called "trial" with an end date and a document limit.

| Question | One place |
|---|---|
| What may they use now, and until when? | `institution_subscriptions` |
| What did they pay? | `billing_records` |
| What do they say they paid, not yet confirmed? | `institutions.payment_claim_*` (a request, not a right) |

## The steps, each one safe to stop after

1. Add a function `current_entitlement(institution)` that reads both places and logs any difference. Change no behaviour. Run it for two weeks.
2. New migration: create a subscription for every institution still on trial. Reversible.
3. Both issuing checks use `current_entitlement`, now read only from the subscription. The old columns are still written.
4. Screens and reports read from it too.
5. Much later: stop writing the old columns. They are not removed, because removing them cannot be undone.

## Risk and effort

* Risk: blocking an institution that should be able to issue. Step 1 shows this before anything changes, and step 3 can be reversed by one release.
* No change for already issued documents, public checks, prices or the MoMo process.

## Recommendation

Do steps 1 to 4 **after the pilot and before switching payments on for everybody**. During a pilot nobody pays,
so the present arrangement is safe enough, and the pilot shows which billing rules are really needed.
