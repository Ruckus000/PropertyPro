# PropertyPro Florida: our own paid plans, prices and features (from repo code)

All paths are relative to the worktree root. Line numbers are from the worktree checkout (branch `dev/zero-budget-landscape-review-84744c`, HEAD `ec9085fad`). `docs/gtm/05-OUTREACH-RESEARCH-2026-12.md` (PR #1674, commit `4b180ea3b`) is NOT in this worktree; I read it via `git show 4b180ea3b:docs/gtm/05-OUTREACH-RESEARCH-2026-12.md` (line numbers below refer to that blob). Nothing was run against a database, so "live in production" status is stated only where code or docs say it.

## 1. Plans, monthly prices, community types

### Takeaway
Three plans: Essentials $199/mo and Professional $349/mo (condo and HOA), Operations Plus $499/mo (apartments only). Management firms have no self-serve price card; marketing says "Let's talk" and a volume discount of 10/15/20% applies on top of the same per-community plan prices.

### Cited Findings
- Plan IDs are `essentials`, `professional`, `operations_plus` — `packages/shared/src/plans/types.ts:12`.
- Which plans each community type can buy: condo_718 and hoa_720 get Essentials + Professional; apartment gets Operations Plus only — `packages/shared/src/plans/types.ts:28-32`.
- Prices (display): Essentials $199 (`packages/shared/src/features/plan-features.ts:64`), Professional $349 (`:109`), Operations Plus $499 (`:145`). Mirror table `PLAN_MONTHLY_PRICES_USD` at `plan-features.ts:157-161`.
- The file says display prices do not determine what Stripe charges; authoritative price is the `stripe_prices` table / Stripe price objects — `plan-features.ts:32-37`. Production Stripe values were not verifiable from code.
- Signup picks plans via `getSignupPlansForCommunityType(communityType)` which returns `SIGNUP_PLAN_OPTIONS[communityType]` (`apps/web/src/lib/auth/signup-schema.ts:122-126`); options are derived from `PLANS_BY_COMMUNITY_TYPE` and `PLAN_FEATURES` (name, price) (`signup-schema.ts:54-63`, `:68-72`). Signup blurbs (`signup-schema.ts:36-43`): Essentials "Website, statutory document posting, owner portal, and announcements."; Professional "Full platform with e-sign, violations, ARC, finance, and more."; Operations Plus "Full apartment operations with lease tracking, packages, and visitors."
- Marketing pricing table shows only three columns: Essentials $199/mo ("Self-managed condos and HOAs getting compliant", flag "Where most boards start"), Professional $349/mo ("The full single-community toolkit"), Property Manager "Let's talk" ("Management companies running portfolios", CTA "Talk to us" -> `/contact`) — `apps/web/src/components/marketing/pricing-plans.ts:36-70`. Apartment Operations Plus does not appear on the marketing pricing table.
- Marketing CTAs hardcode `communityType=condo_718` — `pricing-plans.ts:45,58`.
- Heading copy: "Per association, not per owner." — `apps/web/src/components/marketing/pricing-section.tsx:33`.
- Legacy plan ids map: `compliance_basic`, `compliance_plus_mobile` -> essentials; `full_platform` -> professional; `apartment_operations` -> operations_plus — `packages/shared/src/plans/types.ts:74-79`.
- Plan descriptors: Essentials max 3 admins, Professional and Ops Plus unlimited — `plan-features.ts:62,107,143`. The cap is enforced when assigning admin roles: `apps/web/src/lib/services/role-management-service.ts:86-95`.
- Site-assets storage quota: Essentials 100 MB, Professional 500 MB, Operations Plus 2 GB — `plan-features.ts:65,110,146`.

### Inferences
- The only self-serve public price points for a Florida condo/HOA are $199 and $349 per association per month. The $499 apartment plan is reachable at signup but not shown on the marketing pricing table.

### Gaps
- Actual Stripe production price amounts (stripe_prices rows) not checkable read-only; code declares them equal to display prices (`scripts/lib/stripe-price-catalog.ts:76-95`).

## 2. Feature matrix per plan (what each plan unlocks)

### Takeaway
Essentials = compliance + website + owner portal + notices; Professional adds e-sign, violations, ARC, finance, voting, polls, board forum, work orders, amenities, packages/visitors, calendar sync, accounting connectors, custom domain, polish blocks and custom CSS. Operations Plus is Professional's operations features plus lease tracking and portfolio templates, minus statutory/condo items.

### Cited Findings
Source: `PLAN_FEATURES` in `packages/shared/src/features/plan-features.ts:38-148`. A feature omitted defaults to false (`:29-30`). At runtime the effective feature is plan AND community-type (`:7-8`); community-type flags are in `packages/shared/src/features/community-features.ts:23-150`.

| Feature flag | Essentials | Professional | Operations Plus | Source lines |
|---|---|---|---|---|
| Compliance checklist, statutory categories | yes | yes | no | plan-features.ts:41-42, 71-72, (absent 113-142) |
| Meetings | yes | yes | yes | :43, 73, 115 |
| Public notices page, transparency page | yes | yes | no | :44-45, 74-75 |
| Owner role, requires public website | yes | yes | no | :46-47, 76-77 |
| Announcements | yes | yes | yes | :48, 78, 116 |
| Emergency notifications | yes | yes | yes | :49, 79, 117 (SMS leg is disabled, see section 5) |
| Site editor | yes | yes | yes | :50, 96, 133 |
| Insurance hub | yes | yes | no | :53, 100 |
| Reserve transparency | yes | yes | no | :56, 101 |
| Snowbird digest | yes | yes | yes | :57, 102, 138 |
| Storm-damage intake | yes | yes | yes | :60, 105, 141 |
| E-sign | no | yes | yes | :81, 118 |
| Violations | no | yes | yes (but apartment community type = false, community-features.ts:115) | :82, 119 |
| ARC | no | yes | yes (type-gated off for apartment, community-features.ts:116) | :83, 120 |
| Maintenance requests | no | yes | yes | :84, 121 |
| Finance | no | yes | yes | :85, 122 |
| Voting (e-voting) | no | yes | no | :86 (see section 5: attorney-review gate) |
| Polls | no | yes | yes | :87, 123 |
| Community board (forum) | no | yes | yes | :88, 124 |
| Work orders | no | yes | yes | :89, 125 |
| Amenities | no | yes | yes | :90, 126 |
| Package logging, visitor logging | no | yes | yes | :91-92, 129-130 (HOA type = false, community-features.ts:82-83) |
| Calendar sync | no | yes | yes | :93, 127 |
| Accounting connectors | no | yes | yes | :94, 128 |
| Site polish blocks, custom CSS | no | yes | yes | :97-98, 134-135 |
| Site custom domain | no | yes | yes | :99, 136 |
| Lease tracking | no | no | yes (apartment type only, community-features.ts:105) | :131 |
| Portfolio site templates | no | no | yes | :137 |
| Max admins | 3 | unlimited | unlimited | :62, 107, 143 |

Marketing-vs-code comparison (`apps/web/src/components/marketing/pricing-plans.ts`):
- "Included in every plan" list: Unlimited board members, Unlimited owners, Statute monitoring, Hosting and SSL, **Custom domain**, Audit trail export, Compliance list & deadlines, Meeting notices & minutes — `pricing-plans.ts:8-17`. CODE DISAGREES on custom domain: `hasSiteCustomDomain` is true only for Professional and Operations Plus (`plan-features.ts:99,136`), absent from Essentials (`:40-61`). Also "Unlimited board members" vs Essentials `maxAdmins: 3` (`plan-features.ts:62`) — whether board members count as admin roles was not traced (admin count uses `countAdminRoles`, `role-management-service.ts:92`).
- Differing rows: website/portal "Branded" on Essentials and Professional, "White-label" for Property Manager; "Mobile resident portal" not in Essentials, included in Professional and Manager; "E-sign, maintenance & violations" not in Essentials; "Portfolio roll-up & bulk posting" and "Volume pricing & dedicated onboarding" only for Manager — `pricing-plans.ts:79-110`. Code check: e-sign, maintenance, violations match (Essentials lacks them). I found no plan flag for a "mobile resident portal" in `PLAN_FEATURES` or `CommunityFeatures`, so the Essentials exclusion of mobile is not visible as a plan gate in `plan-features.ts` (route `/mobile` exists, `apps/web/src/app/mobile/layout.tsx`; I did not trace whether it is plan-gated elsewhere).
- Feature copy shown in upgrade dialogs (`packages/shared/src/features/plan-feature-copy.ts:24-150`) advertises e.g. "Resident self-service to view, dispute, or pay outstanding fines" for violations (`:40`), "pay-online (Stripe-backed)" for finance (`:66`), "Per-unit voter authentication (§718.128 / §720.317)" for voting (`:74`), and "Two-way sync ... QuickBooks or Xero" for accounting (`:126-127`). Several of these are gated off (section 5).

### Inferences
- Voting appears only on Professional and not on Operations Plus; polls are available to both.
- "Violations/ARC" on Operations Plus in the plan table are dead for apartments because the community-type table turns them off (the effective feature is the intersection).

### Gaps
- Whether the "Mobile resident portal" row is enforced by any gate.
- Whether "Unlimited board members" holds given the Essentials 3-admin cap.

## 3. Billing mechanics: trial, card, annual, setup fee, per-unit, unit caps

### Takeaway
30-day trial with card required, no setup fee, flat price per association (no per-unit pricing, no unit cap found), annual billing exists in code at 10x monthly but is not advertised on the marketing page.

### Cited Findings
- Trial: `SIGNUP_TRIAL_DAYS = 30` — `packages/shared/src/billing/signup-trial.ts:2`. Applied as `trial_period_days` in Stripe Embedded Checkout — `apps/web/src/lib/services/stripe-service.ts:152`.
- Card required: marketing line "30-day free trial; card required to start." — `packages/shared/src/billing/signup-trial.ts:6-8`; shown with "Nothing is charged until the trial ends." — `pricing-section.tsx:103-105`. FAQ: "A 30-day trial on both self-serve plans. A card is required to start, and you won't be charged until the trial ends unless you cancel first." — `apps/web/src/components/marketing/faq-section.tsx:30` (the string is at line 30 of the file; the QUESTIONS entry is the last one).
- No setup fee: "No setup fee · cancel anytime" — `pricing-section.tsx:106`. No setup-fee line items found in Stripe checkout code (`stripe-service.ts:148-155` has a single recurring price line item).
- Billing is per community, flat: one line item, quantity 1 — `stripe-service.ts:149`. No per-unit or per-owner pricing found; "Per association, not per owner." — `pricing-section.tsx:33`. No unit-count cap found in `plan-features.ts` or billing code (grep for maxUnits/unit cap in marketing, billing and features returned nothing).
- Annual billing: code supports `billingInterval: 'month' | 'year'` (`apps/web/src/app/api/v1/subscribe/contract.ts:21`); price catalog sets annual at 10 months of price (`scripts/lib/stripe-price-catalog.ts:76-90`), i.e. Essentials $1,990/yr, Professional $3,490/yr, Operations Plus $4,990/yr. Change-plan UI has a month/year toggle with "2 months free" factor — `apps/web/src/components/settings/change-plan-form.tsx:67`. Signup checkout always uses `'month'` — `stripe-service.ts:145` (`resolveStripePrice(planId, communityType, 'month')`). Annual is NOT mentioned in `pricing-plans.ts`/`pricing-section.tsx`.
- Adding a community to an existing firm group: Checkout with NO trial — `stripe-service.ts:356` comment "No trial (PM is already a paying customer)", `:358-385`.

### Inferences
- Self-serve signup is monthly with a 30-day card-up-front trial; annual (about 17% off) is only reachable after signup via change plan.

### Gaps
- Whether annual stripe_prices rows exist in production (catalog script says they should; not verifiable read-only).
- Whether Stripe in production is in live mode with those prices; the admin note says billing defaults to LIVE (CLAUDE.md), not verified here.

## 4. Management-firm pricing

### Takeaway
A firm pays the same per-community plan price as a single association, reduced by a portfolio-wide volume discount: 0% at 1-2 communities, 10% at 3-5, 15% at 6-10, 20% at 11+. The Property Manager marketing card has no price ("Let's talk") and no self-serve signup; adding communities after the first is self-serve for the existing root manager.

### Cited Findings
- Tier thresholds: >=11 communities = tier_20 (20%), >=6 = tier_15 (15%), >=3 = tier_10 (10%), else none — `apps/web/src/lib/billing/tier-calculator.ts:3-8`; percentages `:19-26`; Stripe coupon ids `volume_10pct`/`volume_15pct`/`volume_20pct` — `:10-17`.
- Discount is applied as a Stripe coupon to every active subscription on the group's Stripe customer, replacing any prior volume coupon — `apps/web/src/lib/billing/volume-discounts.ts:31-62`; tier recomputed on membership change — `apps/web/src/lib/billing/billing-group-service.ts:41-126`, call at `:451`.
- Per-community previews are `base * (1 - pct/100)` — `apps/web/src/lib/billing/pricing-preview.ts:30-34`.
- Adding a community: only a root manager who owns the billing group (or the sole root of a single community with a Stripe customer, who bootstraps the group) — `apps/web/src/lib/pm/add-community-access.ts:1-17, 39-68`. Refusal text: "Only the root manager who pays for this portfolio can add a community." — `:71-72`. The add flow offers the same plans/prices ("Plan ... — $X/mo") — `apps/web/src/components/pm/add-community-modal.tsx:94, 173`; shows "N% volume" — `:288`.
- No trial on added communities — `stripe-service.ts:356`.
- Property Manager marketing card: amount "Let's talk", CTA "Talk to us" -> `/contact`; includes White-label website/portal, Portfolio roll-up & bulk posting, Volume pricing & dedicated onboarding — `pricing-plans.ts:62-69, 79-109`. `/contact` hosts a `PortfolioInquiryForm` that writes `marketing_leads` with `source = 'pm_inquiry'` — `apps/web/src/components/marketing/portfolio-inquiry-form.tsx:6-12`.
- A firm cannot sign up by itself: "a firm cannot sign up by itself. Pricing reads 'Let's talk' and the path ends in a contact form." — `docs/gtm/05-OUTREACH-RESEARCH-2026-12.md` (git blob 4b180ea3b) lines 128-129. Mechanically, a firm can sign up as a normal single community on the self-serve flow, then add communities (inference from `add-community-access.ts:56-67`).
- Volume discounts count "active communities" in the billing group — `billing-group-service.ts:84` (`determineTier(count)`).

Per-community monthly price for a firm (computed by me from the tier percentages above and plan prices in section 1; rounded to cents; total = per-community x N):

| Communities in group | Discount | Essentials ($199) | Professional ($349) | Operations Plus ($499) |
|---|---|---|---|---|
| 1-2 | 0% | $199.00 | $349.00 | $499.00 |
| 3 | 10% | $179.10 ($537.30 total) | $314.10 ($942.30) | $449.10 ($1,347.30) |
| 6 | 15% | $169.15 ($1,014.90) | $296.65 ($1,779.90) | $424.15 ($2,544.90) |
| 11 | 20% | $159.20 ($1,751.20) | $279.20 ($3,071.20) | $399.20 ($4,391.20) |
| 20 | 20% | $159.20 ($3,184.00) | $279.20 ($5,584.00) | $399.20 ($7,984.00) |

(5 communities are still 10% and 10 are still 15%: the boundaries are 3, 6, 11.)

### Inferences
- A mixed-plan portfolio gets the same percentage on every subscription, since the coupon is applied to all active subscriptions on the customer (`volume-discounts.ts:38-60`).
- Even at 20% off, the floor for a firm on Essentials is about $159/community/month, above the $0-$119 self-serve competitor range cited in the outreach doc (section 5 below).

### Gaps
- The marketing page never states the 10/15/20% tiers (the only public claim is "Volume pricing & dedicated onboarding", `pricing-plans.ts:105`); I found no public statement of the percentages.
- Whether the volume coupons exist in production Stripe (code assumes ids `volume_10pct` etc.).
- Whether "white-label" and "dedicated onboarding" are delivered, not just advertised; not verified.

## 5. In code vs live: features gated off

### Takeaway
Five legally-sensitive capabilities ship disabled by default via per-community settings flags that only platform admins flip: e-voting elections, violation fines, assessment (rent/dues) payments, SMS dispatch, and generated notice PDFs. They are in code and advertised in plan copy but should be treated as NOT generally live. Whether any production community has them on is not visible from code.

### Cited Findings
- Per-community flags, strict `=== true`, absent = disabled, toggled by platform admins via `apps/admin` — `packages/db/src/schema/communities.ts:100-107` and the flag list `:115-130`: `electionsAttorneyReviewed` (e-voting, §718.128 gate, F-08), `violationFinesEnabled` (no fine cap/committee record yet, F-04), `assessmentPaymentsEnabled` ("Off until the Connect flow is proven. Also starts automatic late fees", F-15), `smsDispatchEnabled` (no inbound STOP handler, TCPA, F-10), `noticePdfGenerationEnabled` (generated notices state legal conclusions, F-05).
- E-voting: `requireElectionsEnabled` throws "Elections are not available until attorney review is complete" unless `electionsAttorneyReviewed` — `apps/web/src/lib/elections/common.ts:18-25`. Migration `0062_secret_ballot` is deliberately unapplied in production; `electionsAttorneyReviewed` "false for every production community on 2026-10-30" — `scripts/verify-prod-schema.ts:17-26` (apply 0062 BEFORE enabling). Also noted in `packages/db/src/schema/communities.ts:115-122` and CLAUDE.md. Plan copy still advertises voting (Professional only) — `plan-features.ts:86`, `plan-feature-copy.ts:70-77`.
- Violation fines: `requireViolationFinesEnabled` throws "Fines are not available for this community" unless `violationFinesEnabled`; blocks writes only — `apps/web/src/lib/violations/common.ts:128-141`. Plan copy still says "fine schedules" and "pay outstanding fines" — `plan-feature-copy.ts:38,40`. Default fine caps are $100 per violation and $1,000 aggregate when overrides unset — `communities.ts:136-147`.
- Assessment payments: `assessmentPaymentsEnabled` checked in `apps/web/src/lib/finance/common.ts:38` and `assessment-automation-service.ts:195`; flag read at `apps/web/src/lib/api/community-membership.ts:185`.
- SMS: ships DISABLED, global env floor `SMS_DISPATCH_ENABLED === 'true'` plus per-community flag; emergency broadcasts degrade to email-only — `apps/web/src/lib/sms/dispatch-flag.ts:1-61`. Marketing/plan copy lists "Emergency notifications" on all plans (`plan-features.ts:49,79,117`).
- Owner decision, 2026-08-09, from project memory (not a repo file): ship fines, assessment payments, SMS/emergency broadcasts and generated legal notices disabled; elections already off; assume zero attorney budget for 90 days; gated features should come off marketing copy or be marked coming soon. Cited from the project memory (not a repo file), referencing `docs/audits/2026-08-09-legal-risk-audit.md` (not opened).
- Launch-readiness doc (dated 2026-08-05, so older than the gating decisions): "Violations, ARC, payments, assessments, elections, e-sign, finance all shipped" — `docs/gtm/03-LAUNCH-READINESS.md:37`; verdict that signup -> Stripe checkout works — `:12-16`; B1 compliance checker captures no lead — `:48-53`; B3 PM tier has no funnel (since addressed by the inquiry form per `portfolio-inquiry-form.tsx:6-12`) — `:94-108`; B4 placeholder testimonial/logos live — `:110-125`; B5 amenities/reservations/work orders are thin: "single `communities/[id]/operations` page", "do not build these before revenue" — `:127-133`. Treat as dated, not current.
- Outreach research (2026-12-21, PR #1674, blob 4b180ea3b): self-serve competitor prices read for 25-150 unit associations ran "$0 to $119 a month", about $125 at 150 units on one vendor's regular rate; two vendors give a website away and say it meets the statute; one $79-$119 vendor advertises a compliance dashboard with score; at least five vendors offer a free checker (lines 113-119). It states "every self-serve competitor price that was read for a 25 to 150 unit association is below $199 a month" (lines 19-22), that the "$55" incumbent assumption in `01`/`02` is wrong (line 139), and that price is the owner's decision after five conversations (lines 143-145). The compliance checker captures no lead (line 141).

### Inferences
- Features that can be truthfully compared today with a competitor's published plan: compliance checklist/deadlines, document posting, public website + owner portal, announcements, meetings/notices, e-sign, maintenance requests, work orders, amenities, package/visitor logs, polls, forum, calendar sync. Features advertised in code/copy but gated off by default (e-voting, fines, online assessment payments, SMS alerts, generated notice PDFs) should be discounted when comparing, unless the owner confirms they are enabled for given communities.
- Plan copy at `plan-feature-copy.ts` still markets some gated features (fines, voting, pay-online); that is a code-versus-live disagreement worth flagging, consistent with the 2026-08-09 decision that gated features should come off marketing.

### Gaps
- Which production communities, if any, have `electionsAttorneyReviewed`, `violationFinesEnabled`, `assessmentPaymentsEnabled`, `smsDispatchEnabled` or `noticePdfGenerationEnabled` set: DB state, not read.
- Whether Stripe Connect payments are operationally ready; `communities.ts:127` says "Off until the Connect flow is proven".
- Whether the accounting connectors (QuickBooks/Xero) and Google two-way calendar sync claimed in `plan-feature-copy.ts:119-127` are actually implemented: not traced.

## 6. Apartment plan (brief)

### Takeaway
Single apartment plan, Operations Plus, $499/mo, no tier below it, same 30-day trial and same Stripe flow; it is on the signup and add-community paths but not on the marketing pricing table.

### Cited Findings
- $499/mo, 2 GB site-asset quota, unlimited admins — `plan-features.ts:113-147`.
- Included: meetings, announcements, emergency notifications, e-sign, maintenance requests, finance, polls, community board, work orders, amenities, calendar sync, accounting connectors, package and visitor logging, lease tracking, full site editor suite (polish blocks, custom CSS, custom domain, portfolio templates), snowbird digest, storm tools — `plan-features.ts:114-142`. Blurb: "Full apartment operations with lease tracking, packages, and visitors." — `signup-schema.ts:41-42`.
- Apartment type has compliance, statutory pages, owner role, voting, violations, ARC, insurance hub and reserve transparency turned off — `community-features.ts:103-140`.
- Apartment has no plan ladder to move up: `PLAN_RANK`/ladders treat `operations_plus` alone — `plan-features.ts:224-247`.

### Gaps
- No marketing price card for apartments found in `pricing-plans.ts`.
