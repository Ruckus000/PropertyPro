# Round 1 — Product engineer

Standing facts (read from code). Prices live in two places that must move together: `PLAN_FEATURES.monthlyPriceUsd` (display only, packages/shared/src/features/plan-features.ts:42-47, 64, 109) and live Stripe price objects keyed through the `stripe_prices` table by plan/community type/interval (apps/web/src/lib/services/stripe-service.ts:42-58). Display copy is a third place: apps/web/src/components/marketing/pricing-plans.ts:40,53. Stripe is live and migrations are applied by hand (repo rule), so anything touching `stripe_prices` rows or a new column is a manual prod step.

## Q1 Self-managed price
**Ruling: change nothing in code now; if a change comes, a lower flat Essentials is the cheapest, banding by units is the dearest.**
- A new price is a new Stripe Price plus a `stripe_prices` row (stripe-service.ts:42-69); `assertPriceRetrievable` fails checkout 500 on a mode mismatch (:81-96). Existing subscribers keep their old Price, so a drop never re-prices them (judgement: no migration of live subs needed since there are none, per brief).
- Banding needs a unit count at checkout. `communities.unit_count` exists and is nullable (packages/db/src/schema/communities.ts:45) and signup collects `unitCount` (apps/web/src/lib/auth/signup-schema.ts:194), but `createEmbeddedCheckoutSession` takes only plan and type, with `quantity: 1` (stripe-service.ts:131-146). Banding = new price per band x plan, new resolver arguments, band-change logic when units change, copy: large.
- Free tier: `PLAN_IDS` and `PLANS_BY_COMMUNITY_TYPE` (packages/shared/src/plans/types) plus the plan-features matrix need a new plan id, and the enum may be a DB type (migration, manual apply). Abuse gate: none exists; large.
- Waiting for five conversations costs nothing in code. Deciding the price first is irreversible only in Stripe/copy, both cheap to edit while there are zero subscribers.
**Change my mind:** a buyer who needs a unit-based quote before any call (then a unit-count form field, not new Stripe objects, is the first step).

## Q2 Firm price and path
**Ruling: publish the existing discount ladder as copy now (small); keep firms on conversation + demo; no self-serve firm signup yet.**
- The ladder is already code: `determineTier` 3/6/11 -> 10/15/20% (apps/web/src/lib/billing/tier-calculator.ts:3-8), applied as Stripe coupons `volume_10pct` etc. to every active sub on the customer (volume-discounts.ts:30-68). Publishing it needs only the firm card, currently "Let's talk" (pricing-plans.ts:65-68).
- A firm path exists after the first community: `decideAddCommunityAccess` lets a root manager with a Stripe customer add communities into a billing group (apps/web/src/lib/pm/add-community-access.ts:44-79); `POST /api/v1/pm/communities` opens the add-community checkout (route.ts:19,71). So a firm self-serves its second door but not its first; the first is a normal signup (judgement: acceptable, it is one 30-day trial).
- Per-door pricing would mean quantity or unit counts on the subscription; today it is per community, flat. Large.
**Change my mind:** a firm refuses to start without a quote for 10 doors; then a written quote using the ladder costs no code.

## Q3 Buying mechanics
**Ruling: keep card-required trial for now; add annual at signup only if cheap; do not shorten trial.**
- Trial is `trial_period_days: SIGNUP_TRIAL_DAYS` = 30 (stripe-service.ts:150-152; packages/shared/src/billing/signup-trial.ts:2). No `payment_method_collection` is set, so Checkout collects a card (judgement from Stripe default; read by agent from code, not Stripe docs).
- Card-less is not a one-liner: it needs `payment_method_collection: 'if_required'` plus `trial_settings.end_behavior.missing_payment_method`, and the webhook switch (route.ts:616-645) has no trial-ending or missing-method case; it handles only created/updated/deleted and payment failure. A trial that ends with no card would need a cancel/pause policy, a dunning email, and tests on live Stripe. Medium-large, with real live-mode risk.
- The marketing line is a single function, and a test asserts the phrase "card required" (pricing-section.tsx:98-104; signup-trial.ts:5-7), so copy and Checkout cannot drift.
- Annual: `resolveStripePrice` already takes `'month'|'year'` (stripe-service.ts:45); change-plan UI computes annual as 10x monthly (change-plan-form.tsx:67-70); subscribe route takes `billingInterval`. The signup call hardcodes `'month'` (stripe-service.ts:131). Offering it at signup is a toggle plus confirmed `year` rows in `stripe_prices` (not verified here, would need a read-only check of the table).
**Change my mind:** outreach replies naming "no card" as the objection.

## Q4 Copy fixes
**Ruling: fix now; small.**
- "Custom domain" is in `INCLUDED_IN_ALL` (pricing-plans.ts:13) but `hasSiteCustomDomain` is Professional-only (plan-features.ts:101); Essentials lacks it (:49-62). Move it to `ROWS` with essentials `null`.
- "Unlimited board members" (pricing-plans.ts:9) vs `maxAdmins: 3` on Essentials (plan-features.ts:62); the cap is enforced (RolesAccessClient.tsx:525-526). Reword to "Unlimited owners and residents; 3 administrator seats on Essentials".
- Switched-off features: Professional carries `hasVoting` (plan-features.ts:97) and the board elections page shows it only when `electionsAttorneyReviewed` (board/layout.tsx:31-32). Row "E-sign, maintenance & violations" (pricing-plans.ts:93) names violations, which the brief says is off. Strip off-state items from copy; no gating code change.
- The pricing test is the cost: pricing copy has asserting tests (pricing-section.tsx:98 comment).
**Change my mind:** none; this is the cheapest change on the list.

## Q5 What the premium buys
**Ruling: say only what the code does today.** Compliance checklist with exact-ms deadlines, notice windows and audit-log export are shipped in every plan (plan-features.ts:51-58; .claude/rules/florida-compliance.md). Do not add a guarantee: it is a new liability and product (judgement). **Change my mind:** counsel clears a written guarantee.

## Q6 Sequence
**Ruling: before first contact, only Q4 copy fixes plus the firm-ladder copy; everything else waits.** All are copy-only (small), so they do not compete with the 5-10 hour week.

## Table
| Change | Size | Files | Main risk |
|---|---|---|---|
| Copy fixes (domain, admin, off features) | small | pricing-plans.ts, its test | copy tests assert text |
| Publish firm ladder | small | pricing-plans.ts | promises a quote path that is manual |
| Annual at signup | small-medium | stripe-service.ts:131, signup UI, `stripe_prices` year rows | missing live year prices 500 checkout |
| Lower flat price | medium | plan-features.ts, `stripe_prices` row, live Stripe Price, copy | display/Stripe drift; manual prod apply |
| Card-less trial | medium-large | stripe-service.ts:147-152, webhook route.ts, lifecycle | trial ends with no card; live mode |
| Unit-banded price | large | schema use, checkout, resolver, webhook, change-plan | band changes, re-pricing live subs |
| Free tier | large | plan ids, matrix, migration | no abuse gate; manual migration |
| Self-serve firm signup | large | new flow over add-community | first-door billing group |

## Strongest argument against me
Zero subscribers means every Stripe object is free to change today; waiting for conversations then fixing under live customers is costlier than getting banding and annual right now. Fair, but buyers have named nothing yet, so building is guessing.

## Brief errors
- "Custom domain in every plan" is correct for copy, and "Essentials caps at three" correct (plan-features.ts:62). No contradiction found.
- Brief says annual is "reachable after signup": confirmed (change-plan-form.tsx:211-227); signup hardcodes month (stripe-service.ts:131).
- Brief says e-voting switched off, yet `hasVoting` is a Professional flag (plan-features.ts:97); it is hidden by an attorney-review flag per community, not by plan.

## Confidence
Q1 medium, Q2 medium-high, Q3 medium (webhook gap read, not run), Q4 high, Q5 medium, Q6 high.
