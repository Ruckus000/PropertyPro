# Round 1: bootstrapped founder economics

Hours are 5 to 10 a week, so about 22 to 43 a month (arithmetic). All hours-per-sale, conversion and churn figures below are **assumptions**, not data: no source in the notes gives one (outreach note §4: no rate found for these buyers).

**Customers needed for monthly revenue (arithmetic, list price, no churn):**

| Price/mo | $1k | $5k | $10k |
|---|---|---|---|
| $99 | 11 | 51 | 102 |
| $129 | 8 | 39 | 78 |
| $199 | 6 | 26 | 51 |
| $349 | 3 | 15 | 29 |
| Firm, 10 x 80 units at $129 x 0.85 ($1,096.50) | 1 | 5 | 10 |
| Firm, same, Essentials $199 x 0.85 ($1,691.50) | 1 | 3 | 6 |

Processing (judgement, Stripe's standard 2.9% + $0.30, not in the notes, unverified): about $6 on $199, $3 on $99. It is 3 to 3.5% at any candidate price, so it does not decide anything.

## Q1 Self-managed price
**Ruling: change nothing in code now. Do not drop to $99 or build bands before five conversations; do prepare a pre-decided fallback ($99 flat) so the decision takes minutes.**
- Price changes before any customer cost nothing in migration (report, "Four options": cost of a wrong first price is low pre-launch), but also gain nothing: no one will see the price until a conversation happens, and the owner will name it verbally anyway.
- Banding (Option C) needs a unit-count field and rules; that is build hours the owner does not have, before any evidence (report, Option C).
- The sales-limited arithmetic favors the board price being low only if boards are reachable. Boards are reachable only by posted letter (outreach §3, §5: 5 of 20 contacts). At an assumed 10 hours of hand-selling per board, 43 hours a month yields about 4 boards, so $1k MRR needs 6 boards at $199 (1.5 months) or 11 at $99 (2.75 months). Boards are a slow channel at any price.
- Free tier: reject. Free users add support load and no revenue; KindHOA and Mosaic already own that slot (report table).

*Change my mind:* 3 of the first 5 conversations name price or a free option as the blocker (outreach §5 stop rule), or a buyer names what they pay today below $100.

## Q2 Firm price and path
**Ruling: publish a per-community number and keep firms on conversation plus demo. No self-serve firm signup now.**
- Firms are the only path to meaningful revenue on 5 to 10 hours: 3 firms of 10 associations at the 15% Essentials tier = $5,074 MRR; the same takes 26 boards at $199. Hand-selling cost per firm is plausibly 15 to 25 hours (assumption) against about 10 per board, so revenue per hour is roughly 3 to 4x higher.
- Support load (judgement): one firm with 10 associations is one decision-maker, one onboarding, one billing contact. Ten separate boards are ten volunteer turnovers, ten sets of questions, ten cards. Per-association support is lower for firms; per-incident risk is higher (one churn removes 10).
- "Let's talk" costs a conversation, which is free and wanted at this stage (the first five conversations are the plan). Self-serve firm signup is engineering time spent before anyone has asked for it.
- Publishing the volume tiers is one copy edit and removes the surprise; per-door pricing (Option D) invites a $0.55 comparison with PayHOA (report firm table).

*Change my mind:* two firms ask "can we just sign up?" or one stalls solely because no price is visible.

## Q3 Buying mechanics
**Ruling: drop the card requirement only if signups turn out to be the bottleneck; advertise annual now (copy only); leave trial at 30 days.**
- Annual at 10x monthly exists (`stripe-price-catalog.ts:76-90`, per our_own_plans §3). Cash up front is worth most to a $0 budget: one $1,990 annual = 10 months of cash today. Advertising it is a link on a page, not a build.
- Card-less trial removes a conversion barrier, but with zero traffic the barrier is not the constraint (judgement); it adds unpaid-trial support. Revisit when a lead abandons at checkout.

*Change my mind:* two warm prospects decline at the card step.

## Q4 Copy fixes
**Ruling: fix now, by deletion.** Remove "Custom domain" from the every-plan list (`pricing-plans.ts:8-17` vs `plan-features.ts:99,136`) and show it under Professional; change "Unlimited board members" because Essentials caps admins at 3 (`plan-features.ts:62`); strip voting, fines, pay-online, text alerts from advertised copy (`plan-feature-copy.ts:38-77`). Deletions take under an hour and remove claims a buyer can cite against us. Leave Professional's price copy alone.

*Change my mind:* a trace shows board members are not admin roles (our_own_plans §2 left this untraced), which would excuse only the second item.

## Q5 What the premium buys
**Ruling: do not claim a premium yet.** The report finds no evidence anyone pays more for a clock (willingness_to_pay "Gaps": no budgets or minutes found). A $14,000 guarantee cannot be matched by a $0-budget founder. Say what works today: deadline clock, 14-day/48-hour notice windows, audit-trail export, records-request log, association-owned portal. Pitch records-request risk, not website fines (willingness_to_pay: no stated website penalty). Price follows what buyers repeat back.

*Change my mind:* a buyer, unprompted, asks what the deadline clock costs.

## Q6 Sequence
**Ruling: before the first contact, do only (a) the Q4 deletions, (b) a one-page firm price sheet, (c) an inbox and a written list of the 20 contacts. Everything else waits.**
- Outreach §5 stop rule: fewer than 10 contacts by day 7 means stop all other work. The scarcest resource is hours, so every pre-send task is a trade against sending.
- Sent contacts: 20 at the first-20 split (outreach §5). Total time ~15 hours.
- A wrong first price pre-contact costs a re-quote. A wrong price after one signup costs an anchor (report, "Four options"): the first customer sets a firm's expectation for all 10 associations.

*Change my mind:* none of the 20 reach a decision-maker by week 4 (outreach stop rule).

## Strongest argument against my position
A fair opponent says: price is the main evidence-backed gap (report conclusion: 2x to 4x the cluster), so deferring it wastes the cheapest chance to remove an objection before the first call. A board seeing $199 beside $0 to $70 may simply not reply, which would make "wait for conversations" circular: no conversations, no evidence. Cutting Essentials to $99 costs one config edit.

## Brief errors
- The brief says price is settled "after the first five conversations"; the outreach study says to stop and decide when 3 of the first 5 name price (outreach §5), which is a trigger, not a fixed count.
- The brief says Essentials caps admin roles at three and the page says unlimited board members, as a settled mismatch; our_own_plans §2 says whether board members count as admins was not traced.
- Otherwise the brief matches the evidence.

## Confidence
Q1 medium. Q2 medium. Q3 low. Q4 high. Q5 medium. Q6 medium.
