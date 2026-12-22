# Study brief: how PropertyPro should proceed on pricing

Date: 2026-12-21. You are one of seven experts in an adversarial study. Each expert argues from a
different discipline. Disagreement is the point: do not soften your view to match what you guess
others will say.

## The situation

PropertyPro Florida sells compliance-first association software (statutory website, owner portal,
posting-deadline checklist, meeting-notice windows, audit-trail export) to Florida condo and HOA
associations. Facts:

- **Price today:** Essentials $199/mo and Professional $349/mo per association, flat (no per-unit
  scaling). Firms get 10% off at 3+ communities, 15% at 6+, 20% at 11+, but the tiers are published
  nowhere and the firm card on the pricing page reads "Let's talk" and ends in a contact form.
- **Buying today:** 30-day trial, card required. Annual billing (10x monthly) exists in code but is
  only reachable after signup and is not advertised.
- **Customers:** none. No outreach has ever been sent.
- **Owner's constraints:** solo founder, $0 budget, no industry network, 5 to 10 hours a week.
- **Switched off in production:** e-voting (attorney-gated), violation fines, online assessment
  payments, text alerts. Plan copy still advertises some of them.
- **Copy mismatches:** pricing page lists "Custom domain" in every plan; code gives it only to
  Professional. Page says "Unlimited board members"; Essentials caps admin roles at three.
- **Earlier recommendation (outreach study):** lead with small South Florida management firms by
  call and email, run a small letter test to self-managed boards, and settle price after the first
  five conversations, asking what buyers pay today before naming a price.
- TownSq's $90 Pro plan includes digital voting at no extra charge.

## The evidence base (read what your discipline needs; cite it)

All paths are relative to
`docs/gtm/06-PRICING-2026-12/`.

- `reports/Competitor pricing for Florida associations.md` — the pricing report (start here).
- `research_notes/Competitor pricing for Florida associations/*.md` — its five source notes
  (our own plans with code citations, Florida website vendors, self-serve platforms, management-firm
  software, willingness to pay / statute exposure).
- `research_notes/Pricing study how to proceed/outreach_research_2026_12.md` — the outreach study.
- `docs/gtm/01-RECONCILIATION.md` … `04-90-DAY-PLAN.md` — the August go-to-market docs (partly
  corrected by the outreach study).
- Code, read-only: `packages/shared/src/features/plan-features.ts`,
  `apps/web/src/components/marketing/pricing-plans.ts`, `apps/web/src/lib/billing/`,
  `apps/web/src/lib/pm/add-community-access.ts`, signup under `apps/web/src/app/signup` and
  `apps/web/src/app/api/v1/auth/signup/`, `apps/web/src/app/api/v1/subscribe/`.

## The questions to rule on

- **Q1. Self-managed price.** Hold $199/$349, drop Essentials (e.g. $99), band by unit count
  (e.g. $79/$129/$199), add a free tier, or something else? Change it now, or only after the first
  five conversations?
- **Q2. Firm price and path.** Publish a firm price? Per door, per community, or both? Open a
  self-serve firm signup now, or keep firms on conversation + demo?
- **Q3. Buying mechanics.** Drop the card requirement on the trial? Offer annual billing at signup?
  Trial length?
- **Q4. Copy fixes.** Fix the custom-domain, admin-cap and switched-off-feature claims now? How?
- **Q5. What the premium is for.** If we charge more than the $40–130 cluster, what do we say it
  buys, given HOA Cloud sells a $14,000 guarantee at the same $199?
- **Q6. Sequence.** What happens before the first outreach contact goes out, and what waits for
  conversations? (The outreach study named "nothing gets sent" as the biggest risk.)

## Rules of argument

1. Every factual claim cites a path:line, a note file and section, or a URL already in the notes.
   Anything else is labelled **judgement**. Do not invent industry statistics, conversion rates or
   survey numbers. If you believe a number exists but cannot cite it, say so.
2. Read-only. Do not edit any file except your own output file. Do not run the app, tests,
   migrations, or anything touching a database or Stripe. Do not read `.env` files.
3. You may open one web page only if your argument turns on a fact missing from the notes; cite
   the URL and mark it "read by agent, unverified". Never report that something does not exist
   because a search returned nothing.
4. This is not legal advice. Statute readings are readings.
5. The brief itself may contain an error. Check the brief's facts against the evidence and report
   any that the evidence contradicts.
