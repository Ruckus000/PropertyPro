# Pricing study: how to proceed

> **Outcome (2026-12-22):** the copy sweep shipped (PR #1675). The owner then chose Essentials $99 and Professional $199 straight away (PR #1678) rather than holding $199 behind the triggers below. The triggers and dissents are kept as the record of the argument.

**Date:** 2026-12-21
**Method:** seven experts, each from a different discipline, argued six questions in two rounds. In round one they wrote independently; in round two each read all the others and conceded or rebutted. The judge (Claude) checked the disputed facts in the code and ruled. Every position and rebuttal is in `research_notes/Pricing study how to proceed/`.
**Evidence base:** the competitor pricing report of the same date (`reports/Competitor pricing for Florida associations.md`), its five source notes, the December outreach study and the code.
Nothing here is legal advice.

## The ruling in brief

1. **The headline price stays at $199 / $349 for now.** The fallback is written down today: flat **$99 Essentials**, switched on by a trigger, not by a mood. Seven of seven agree.
2. **Before the first outreach contact, the only blocking work is a copy sweep.** The site advertises things the product does not do, and the worst of them is on the home page. Seven of seven agree.
3. **Publish the firm volume ladder**, per community, with whole-portfolio arithmetic, and keep firms on conversation plus a demo. Seven of seven agree.
4. **Claim no premium.** Sell only what works today: the posting-deadline clock, the 14-day and 48-hour notice windows, and the audit-trail export. Do not build the records-request log before outreach. Seven of seven agree.
5. **Keep the card on the trial for the first sends,** and offer a card-free start by hand (a tailored demo). The card-less change is smaller than first thought and is queued second (6 to 1).
6. **Do not advertise annual billing on the page until signup can take it.** The judge overrules the majority here (see D-annual).

## What the study found that nobody asked about

**The home page advertises a feature that does not exist.** A tile reads "Records requests, logged — A timestamp, an owner, and a clock on the duty", showing "Request #114 received, 6 days left" (`apps/web/src/components/marketing/product-section.tsx:66-74`). The FAQ says the records-request exposure is "the one we're built around" (`faq-section.tsx:14`). The product engineer searched the schema, the API routes, the services, the components and the public association site, and found no records-request feature under any name. Building it would take an estimated 4 to 6 days: a table, a migration applied by hand, a route, the UI, and a working-day clock that does not exist yet.

This matters beyond pricing. Three of the seven experts proposed that very log as the reason to charge more than the $40 to $130 cluster, before the judge checked. A buyer who reads the home page would make the same mistake. Because the trial takes a card, a claim for something that is off turns into a charge for it. That is why the claims-and-risk lens ranked the sweep above every pricing change.

**The planted error.** The brief stated that TownSq's $90 plan includes digital voting at no extra charge. It does not: voting is $250 per event plus a $25 setup fee. Only two of seven experts (the pricing strategist and the red team) caught it. The other five did not check the brief against the evidence. Treat any single expert's factual claim as unverified unless it carries a citation, as this report's rulings do.

## Rulings by question

| | Ruling | Vote | Dissent kept on record | Reopen when |
|---|---|---|---|---|
| **Q1. Board price** | Hold $199 / $349. Flat $99 Essentials is the pre-committed fallback, not bands, not a free tier | 7–0 on hold. 6–1 on the fallback's form | Red team: flat $99 still sits above PayHOA at 25 to 50 units ($49 to $59), so quote bands out loud even if the page shows $99 | Either trigger below fires |
| **Q2. Firm price** | Publish the 10/15/20% ladder per community, with a worked 10-association example. Firms stay on conversation, demo and the existing add-community checkout | 7–0 | Board volunteer (round one) wanted a per-door number. Withdrawn in round two | A firm asks for per-door pricing by name |
| **Q3. Buying mechanics** | Keep the card and the 30-day trial, with accurate wording about the first charge. Offer a card-free start by hand. Annual: see D-annual | 6–1 | Engineer: card-less is feasible and small to medium; do it right after the copy | The first prospect names the card as a blocker |
| **Q4. Copy** | Delete the false claims now: the sweep list below | 7–0 | None | — |
| **Q5. Premium** | No premium claim and no guarantee. Name only what ships | 7–0 | Red team: without a guarantee or the log, $199 has no defence beyond a conversation | Two of the first five conversations raise records requests unprompted |
| **Q6. Sequence** | Only the copy sweep blocks the first send. The ladder copy and a one-page firm sheet go out in the same pass. Everything else waits | 7–0 | Red team: everything except copy can follow in week 2 | — |

## The disputes, and how they were settled

**D1. What the fallback price is.** Round one had three shapes: flat $99 (strategist, founder), bands of $79 to $129 by unit count (red team), and a free entry plus $79 to $99 (board volunteer). Flat $99 won 6 to 1, because:
- it is one new Stripe price and one config change (engineer);
- bands need a unit-count field, a written definition of "unit" and checkout changes, because checkout sends `quantity: 1` (`stripe-service.ts:131-146`);
- a free tier sends firms to Mosaic and KindHOA for free and adds support load that a 5-to-10-hour week cannot carry.

The red team's objection stands: at 25 to 50 units, $99 is still about twice PayHOA.

**D2. The card.** In round one the engineer said a card-less trial was a medium-to-large build, because the Stripe webhook had no trial-end handling. Most experts then conceded the card on that basis. In round two the engineer corrected the claim: the webhook does mirror subscription status and payment failures. What is actually missing:
- a `trial_will_end` case and a reminder email;
- `payment_method_collection: 'if_required'`;
- `trial_settings.end_behavior.missing_payment_method: 'cancel'` on the checkout call (`stripe-service.ts:135-153`).

That makes it small to medium. The consensus therefore partly rested on a premise its own source revised, so the judge keeps the card only for the first sends and queues the change second. Stripe's default trial-end behaviour was not checked against Stripe's documentation; do that before building.

**D3. Publishing the firm ladder.** The fear is that $159.20 a community beside KindHOA's $49 loses a spreadsheet comparison. All seven still publish it, because a number can be forwarded inside a firm and "Let's talk" cannot (board volunteer). The red team's condition is adopted: show the whole-portfolio figure, and make no claim of being cheaper. Remove "white-label" and "dedicated onboarding" from the firm card until someone can deliver them (claims-and-risk, firm insider).

**D4. The records-request log.** Unanimous: do not build it before outreach, and remove the claim now. Build it only if buyers raise records requests unprompted (founder's bar: two of the first five). The engineer adds that HOA Cloud already sells a records-request clock, so the log is parity, not a premium.

**D-annual. Advertising annual billing (the judge overrules the majority).** Five experts said to advertise annual in copy. But signup always checks out monthly (`stripe-service.ts:131` hardcodes `'month'`). Annual is reachable only through change-plan after signup, and nobody verified that live yearly Stripe prices exist. Advertising a buying option the signup page cannot deliver is the same fault this study exists to remove. So: offer annual by conversation or invoice (board volunteer), and add it to the page only once signup supports it.

## The copy sweep (blocks the first send)

Delete or reword now:

| Where | Claim | Problem |
|---|---|---|
| `product-section.tsx:66-74` | "Records requests, logged …", "6 days left" | Not built |
| `product-section.tsx:33` | "Records request form: Open, web form or signed PDF" | Not built |
| `faq-section.tsx:14` | the records-request risk is "the one we're built around" | Overstated with no log |
| `faq-section.tsx:22` | "You keep your domain either way" | Custom domain is Professional-only (`plan-features.ts:99,136`) |
| `pricing-plans.ts:14` | "Custom domain" listed as included in every plan | Same |
| `pricing-plans.ts:9` | "Unlimited board members" | Not false (the 3-admin cap counts managers, not board designations, `role-management-service.ts:66-71`), but misleading beside the cap. Reword, e.g. "Unlimited owners and board seats; up to 3 managers on Essentials" |
| `pricing-plans.ts` firm card | "White-label", "Volume pricing & dedicated onboarding" | Show the real ladder; drop what cannot be delivered |
| `plan-feature-copy.ts:38-77` and plan rows | voting, fines, pay online, text alerts | Switched off in production. Remove, or mark "not yet available" |

Verify before keeping (claims-and-risk could not confirm these): "Suggested: rules-v2026.1.pdf" (`product-section.tsx:22-23`), notices "posted and mailed" (`:57`), "the file that satisfies it" (`:150-151`), and "encrypted" (`faq-section.tsx:26`).

## Pre-committed triggers (write the dates down)

| If | Then |
|---|---|
| 3 of the first 5 conversations name price or a free option as the blocker | Switch Essentials to flat $99 for new signups |
| Board letters get no reply 21 days after posting (board volunteer: silence is also a price signal) | Quote $99 to the next board batch |
| The first prospect names the card as a blocker | Build the card-less trial (small to medium, test mode first) |
| 2 of the first 5 raise records requests unprompted | Build the records-request log, then claim it |
| Week 4 with fewer than 3 conversations | Change buyer or channel, per the outreach study's stop rule. Do not commission more research |

## What only the owner can decide

1. Approve the copy sweep. It edits the live marketing site.
2. Accept flat $99 as the written fallback and the triggers above, or change them now while no customer exists.
3. Approve publishing the firm ladder with whole-portfolio arithmetic on the pricing page.

## Limits

- The experts were models arguing from roles. Anything they said from "experience" is labelled judgement in their files and is not evidence.
- No buyer has been asked anything. Every price view here is inferred from competitors' list prices.
- Five of seven experts missed the planted error. The rulings rest on facts the judge re-checked in the code, not on expert assertion.
- Stripe's live prices, its default trial-end behaviour, and which production communities have the gated features switched on were not checked.
