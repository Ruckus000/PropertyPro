# Round 1: claims-and-risk counsel (reasoning about risk, not legal advice; statute and FDUTPA readings are readings)

Abbreviations: OOP = research_notes/Competitor pricing for Florida associations/our_own_plans.md; FWV = florida_website_vendors.md; WTP = willingness_to_pay.md (same folder).

## 1. Rulings

**Q4 first, because it governs the rest: fix copy now, before any outreach. Remove, do not caveat.**
- Ruling: delete "Custom domain" from the every-plan list; delete or mark "coming soon" every switched-off capability; state the Essentials admin cap.
- Reasons: the page lists custom domain for all plans (`pricing-plans.ts:8-17`) while code gives it only to Professional/Ops Plus (`plan-features.ts:99,136`; OOP s.2). Upgrade-dialog copy advertises paying fines online, per-unit voter authentication and pay-online finance (`plan-feature-copy.ts:40,66,74`) while the code throws "Elections are not available until attorney review is complete" (`apps/web/src/lib/elections/common.ts:18-25`), blocks fine writes (`violations/common.ts:128-141`) and disables SMS (`sms/dispatch-flag.ts`). The owner already decided on 2026-08-09 that gated features come off copy or read "coming soon" (OOP s.5). Reading (judgement): advertising a paid feature that is switched off is the textbook misleading-representation fact pattern under FDUTPA, and a card-on-file trial makes it a charge, not just a claim. Cost to fix is hours; exposure is unbounded. Price changes can wait; this cannot.
- Change my mind: evidence that the five flags are on for paying communities (they are DB state, unread by OOP s.5 Gaps).

**Q1: do not change price on the strength of copy risk; but never publish a price the page cannot back. Hold $199/$349 publicly only if Essentials' promised content is true after Q4; otherwise price is moot.** Judgement: price is the owner's call after conversations (outreach study, per OOP s.5), and I have no claims-based reason to move it. Band by unit count is the claims-safest if later chosen, since the page already says "per association, not per owner" (`pricing-section.tsx:33`) and a unit band needs a written definition of "units".
- Change my mind: a competitor price dispute alleging our price comparison is false (none cited).

**Q2: publish the 10/15/20% tiers in writing; keep firms on conversation + demo for now; no self-serve firm signup yet.** The tiers are real in code (`tier-calculator.ts:3-8`) and unpublished (OOP s.4 Gaps). Publishing them is safe because it is true; "Let's talk" is not misleading but "Volume pricing & dedicated onboarding" and "White-label" (`pricing-plans.ts:105`) are advertised with delivery unverified (OOP s.4 Gaps), so do not publish those words until a human can deliver them. Self-serve firm signup: a firm can already buy as one community then add (`add-community-access.ts:56-67`), but added communities get NO trial (`stripe-service.ts:356`); that is a disclosure item, not a reason to build.
- Change my mind: delivery of white-label and onboarding is demonstrated on a real firm.

**Q3: keep the card-required trial but disclose it at the point of decision; offer annual at signup only with plain terms.** Disclosure is already decent: "card required to start... nothing is charged until the trial ends" (`pricing-section.tsx:103-106`; `faq-section.tsx:30`). Gap: the page must say the price and the date of first charge and how to cancel. Reading (judgement): Florida's automatic-renewal statute is aimed at consumer contracts and I have not read it; B2B associations are probably outside, but FTC "negative option" norms and chargeback risk apply anyway. Annual at signup (10x monthly, `scripts/lib/stripe-price-catalog.ts:76-90`) raises refund and non-delivery stakes, so disclose "2 months free" without implying a guarantee. Dropping the card is a conversion question for other experts, not a claims one.
- Change my mind: counsel reading that the renewal statute reaches associations.

**Q5: do not match HOA Cloud's $14,000 guarantee. Sell evidence, not insurance.**
- Reasons: HOA Cloud's guarantee is excluded in trial, capped per client per year, with $500/request and $5,000 attorney-fee sub-caps (FWV, HOA Cloud Shield entry, line 76). Only HOA Cloud backs a claim in dollars (FWV:92). Matching it would need reserves, written terms and a legal read; the owner has assumed zero attorney budget for 90 days (OOP s.5). Statute exposure we could truthfully reference: records-request clock 10 working days, $50/day (WTP:46). Say what the product does: posts, tracks the 30-day clock, exports an audit trail. Avoid "compliant" banners; the competitor set splits between "Compliant" and "the board still has to post" (FWV:92). The statute puts website non-posting under no stated penalty (WTP:45), so the premium's honest justification is board protection, not fines (WTP:56).
- Ownership: the statute expects the platform "wholly owned and operated by the association" (WTP:14, a reading). A firm-run, white-labelled portal under a firm's account may conflict, and management-company-hosted sites are named a legal risk (WTP:30,33). Our model (a community-scoped site, `root_manager` per community) can honestly claim association-owned only if the contract says the association owns data and can export it. Do not promise this before the terms exist.
- Change my mind: an attorney opinion or DBPR statement on firm-hosted portals.

**Q6: before first outreach: Q4 fixes, terms of service and refund/cancel wording, and a one-line honest statement of what is live. Waits: price, firm tiers, annual, guarantee.** Reasoning: all outreach references the site; a mailer pointing at a page with false claims is the worst possible first contact.
- Change my mind: none; this is cheap.

## 2. Strongest argument against me
A solo founder with five to ten hours a week and zero customers should not spend any of them on claims hygiene before talking to buyers: buyers will never read the pricing page's feature list, a trial converts or it doesn't, and "coming soon" labels may cost trust more than a quiet omission. Fair point on proportion; my answer is that the fixes are deletions of a few lines, not a project.

## 3. Brief errors
- "Page says Unlimited board members; Essentials caps admin roles at three": the evidence does not establish a mismatch; whether board members count as admin roles was not traced (OOP s.2 Gaps; admin cap at `role-management-service.ts:86-95`). Board status is a `designation`, not a role (CLAUDE.md), so the claim may be literally true. Treat as unresolved, not as a violation.
- "Plan copy still advertises some of them": the specific advertisements are in upgrade-dialog copy (`plan-feature-copy.ts:40,66,74`) and the signup blurb, not verifiably on the marketing page's plan list (`pricing-plans.ts`, which lists "E-sign, maintenance & violations", true without fines).
- The brief says the firm tiers are published "nowhere"; OOP s.4 agrees, but the "Volume pricing" phrase is published (`pricing-plans.ts:105`).

## 4. Confidence
Q1 low; Q2 medium; Q3 medium (statute unread); Q4 high; Q5 medium-high; Q6 high.
