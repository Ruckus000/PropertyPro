# Round 2: SaaS pricing strategist (rebuttal)

Keys: P = `round1_product_engineer.md`; F = `round1_founder_economics.md`; B = `round1_board_volunteer.md`; R = `round1_red_team.md`. Uncited = **judgement**.

## 1. Concessions
- **To the engineer, on the card (D2).** My "drop the card" treated it as free. P:23 shows Checkout would need `payment_method_collection: 'if_required'` plus trial end behaviour, and the webhook switch (`webhooks/stripe/route.ts:616-645`) has no trial-ending or missing-method case. That is a live-Stripe build. Revised: keep the card, fix only the wording (P:24), drop it when outreach replies name "no card".
- **To the judge, on the records log.** My Q5 leaned on the 10-working-day records trigger. The log is not built, so I withdraw that half. What remains ships: deadline clock and audit export (`plan-features.ts:51-58`, per P). That is a feature to name, not a premium to charge.
- **To the founder, on the fallback (D1).** F's pre-decided fallback "so the decision takes minutes" beats my round-1 plan of editing the price page after conversation 3.
- **To the board voice, on annual (B Q3).** Boards ratify one annual invoice more easily than twelve card charges. Invoice or check annual is worth offering to boards that ask.

## 2. Holds
- **D1: flat $99 Essentials, not bands, not free.** Against the red team's $79-$129 bands (R Q1): bands need a unit-count field and a new sentence a treasurer must parse, so it is a build before any evidence. Against the board voice's free entry (B Q1): free has no marginal-cost edge and no viral loop, and it spends 5-10 hours a week supporting non-payers. B itself keeps the deadline clock paywalled, which leaves a free tier that is a brochure.
- **D3: publish the ladder, per community.** Against per-door (B Q2): per-door is a new billing unit; the 3/6/11 ladder and add-community path already run (P:15-16). $159.20 against KindHOA's $49 looks bad only compared bare. Hiding the ladder does not remove the comparison; it removes our chance to frame it. Show a door-equivalent beside it.
- **D5: nothing but copy blocks the first send.** Card change, firm price sheet beyond the ladder, and any records-log build wait.

## 3. Final rulings
- **Q1:** Hold $199/$349 until a stated trigger (3 of 5 conversations name price); pre-commit flat $99 Essentials as the fallback.
- **Q2:** Publish the per-community ladder with a door-equivalent; firms stay on conversation plus demo; no self-serve first-door signup.
- **Q3:** Keep the card and 30 days for now, reworded; advertise annual; revisit on "no card" objections.
- **Q4:** Fix now by deletion: custom domain, admin cap, switched-off features.
- **Q5:** No premium claim; name only what ships (clock, notice windows, audit export).
- **Q6:** Before first contact: Q4 deletions, ladder copy, annual mention. The rest waits.
- **D1:** Flat $99. **D2:** Keep card (build cost). **D3:** Publish per community. **D4:** Do not build the log first; remove or mark "coming soon" the tile and FAQ claim; build only if buyers name it. **D5:** Nothing beyond copy.
