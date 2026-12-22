# Round 2: claims-and-risk counsel (not legal advice; statute and FDUTPA readings are readings)

## 1. Concessions
- **To the judge (fact 2):** I was too narrow. My round 1 (`round1_claims_risk.md` s.1 Q4) fixed pricing-page and upgrade-dialog copy; I never read the marketing home page. The records-request tile is the worst item on it, because the FAQ ties the premium story to that exposure.
- **To `round1_product_engineer.md` and `round1_red_team.md`** (as the judge describes them): do not hand the card-trial question to "conversion". A card-required trial with no trial-end handling (`webhooks/stripe/route.ts:616-645`, per the engineer) is a billing-claims risk, so the FAQ's "you won't be charged until the trial ends" (`faq-section.tsx:30`) must be true in code. I could not verify that and do not rest on it.
- **To the founder on proportion** (`round1_founder_economics.md`): the home-page fixes are deletions of a few lines.

## 2. Advertised, but code I could find does not do it (grep of `packages/db/src` and `apps/web/src`, 2026-12-21)
1. `product-section.tsx:66-74`, tile "Records requests, logged / A timestamp, an owner, and a clock on the duty", with "Request #114 received, 6 days left". Grep for records-request tables/routes/services found only an export-registry entry (`lib/services/export/table-registry.ts`) and a wind-mitigation dialog sentence; no request log. **Not built.**
2. `product-section.tsx:33`, "Records request form: Open, web form or signed PDF", shown on the public records page mock. No such form found. **Not built.**
3. `product-section.tsx:22-23`, "Suggested: rules-v2026.1.pdf" (the queue suggests the satisfying file). No suggestion logic found in the compliance libs I searched. **Unverified; likely mock.**
4. `product-section.tsx:57`, notices "posted and mailed". Email exists; physical mailing not found. **Unverified; "mailed" may mislead.**
5. `product-section.tsx:150-151`, "Every requirement carries ... the file that satisfies it". Depends on item 3. **Unverified.**
6. `faq-section.tsx:14`, "The exposure is a records request you can't answer ... it's the one we're built around." With no request log, "built around" overstates. **Overstated.**
7. `faq-section.tsx:22`, "You keep your domain either way." Custom domain is Professional-only (`plan-features.ts:99,136`). **Misleading on Essentials.**
8. `faq-section.tsx:26`, "encrypted"; `faq-section.tsx:30` trial wording (true per `pricing-section.tsx:103-106`). Encryption claim: **unverified** (Supabase at-rest default is judgement, not cited).
The mock screens are `role="img"` illustrations; a mock showing a feature is still an advertisement of it (judgement).

## 3. Holds
- **D4 (premium story): never build it for outreach; remove the tile and the "built around" sentence now.** Reply to anyone proposing the log as the hook: a feature promised to close a sale and built after is a delivery claim with a card on file. Build only if three of the first five conversations ask for it (the outreach study's own stop-rule shape, `outreach_research_2026_12.md` s.5). Premium justification stays what `round1_claims_risk.md` Q5 said: audit trail and the 30-day clock that exist.
- **D2:** keep the card, but only after the engineer's trial-end gap is verified or the "not charged" wording is hedged. Dropping the card removes the claim risk entirely; I am not opposed if build cost is nil.
- **D3:** publish the ladder (true, `tier-calculator.ts:3-8`); the "$159.20 vs $49" comparison is a pricing fear, not a claims one.

## 4. Final rulings
Q1 hold $199/$349 until five conversations; Q2 publish ladder, firms by conversation; Q3 keep card with accurate wording; Q4 delete items 1, 2, 6, 7 now, verify 3-5 and 8; Q5 sell evidence, no guarantee; Q6 copy sweep of marketing home plus pricing plus upgrade dialogs, then terms, then send.
D1 no claims view; D2 above; D3 publish; D4 drop the tile, build only on demand; D5 only the Q4 sweep (now including the home page) and basic terms block the first send.
