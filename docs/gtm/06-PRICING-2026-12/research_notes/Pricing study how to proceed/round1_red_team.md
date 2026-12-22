# Round 1: red team / competitor strategist

Citations: REPORT = `reports/Competitor pricing for Florida associations.md`; SS = `.../self_serve_platforms.md`; WEB = `.../florida_website_vendors.md`; OWN = `.../our_own_plans.md`; OUT = `outreach_research_2026_12.md`. Competitor behaviour is labelled **judgement**.

## 1. Rulings

**Q1. Self-managed price. Ruling: do not cut now and do not hold forever. Keep $199/$349 as list, add nothing free, and pre-commit to a banded entry price (about $79 to $129 at 25 to 100 units) to be switched on only if 3 of the first 5 conversations name price as the blocker (OUT §5 stop rule).**
- Attack on holding: at 25 units we are $7.96/unit vs PayHOA $1.96 (REPORT, table reading). Only HOA Cloud Shield is at $199, and it adds a $14,000 guarantee (WEB:76). **Judgement:** HOA Cloud's reply to us is to say "same price, plus a guarantee."
- Attack on "deadline clock and audit export justify a premium": HOA Cloud sells a "statutory deadline engine" and records-request clocks (WEB:76); CondoComplyFL shows a score; Mosaic gives a free posted-and-missing checklist; KindHOA lists "30-day posting reminders" (REPORT; SS Florida claims). The clock is "level with the specialists, not unique" (REPORT). Mosaic and KindHOA hand a board "good enough" for $0.
- Attack on a cut: KindHOA is $0/$29 flat at every size (SS) and Mosaic and Neighborhood.online start free. We cannot win a race to $0. A cut to $99 still sits above PayHOA at 25 to 50 units and above KindHOA's $29. **Judgement:** a cut tells the buyer the premium was never real, and with zero customers we have no cost base to bargain down from, only a story.
- Free tier: **Judgement:** attacked hardest. KindHOA's free plan already includes violations, ARC, polls and elections (SS), so a free tier of ours is strictly weaker, and a solo founder at 5 to 10 hours a week pays for every free support request.
- Change my mind: two or more of the first five conversations say they pay under $60 today and would not move; or one says they would pay $199 for the clock (then hold, and drop the pre-commitment).

**Q2. Firm price and path. Ruling: publish a firm card now, per community with a per-door floor, and open self-serve firm signup only for what already works (adding communities after the first is already self-serve, OWN:105-113).**
- Attack on keeping "Let's talk": KindHOA offers a self-serve firm trial at $49/community (SS) and PayHOA publishes $0.55/door with a $275 minimum (SS, REPORT firm table). A 10-association, 800-door firm pays us $1,691.50 to $2,966.50 vs $440 to $780 there (REPORT). **Judgement:** a firm comparing three tabs closes ours first, because a hidden price reads as high.
- Attack on publishing a low door price: it undercuts our own per-association price (REPORT option D caveat) and there is no firm budget evidence at all (REPORT firm section: "none of the notes contains a firm's budget"). Hence publish the tiers we already have (10/15/20%, OWN:105) with the arithmetic, not a new low number.
- Change my mind: one firm says the firm, not each association, must pay, or a firm names a door price it pays today.

**Q3. Mechanics. Ruling: drop the card, advertise annual at 10 months, keep 30 days; extend only if the conversations say so.**
- KindHOA 60 days no card; PayHOA, SoShiny, HOA Express 30 days no card (SS). Ours: card required (OWN:88-92). Card-up-front is the weakest contrast with every rival and costs nothing in margin to remove (REPORT conclusion). Annual billing exists in code and is unreachable at signup (OWN:92).
- Risk: no-card trials on a $199 product mean more tire-kickers for a solo founder. **Judgement:** still preferable to losing the board at the form.
- Change my mind: trial volume exceeds what 5 to 10 hours a week can support.

**Q4. Copy fixes. Ruling: fix now.** "Custom domain" is in the every-plan list (`pricing-plans.ts:8-17`) but code gives it only to Professional (`plan-features.ts:99,136`); "Unlimited board members" vs `maxAdmins: 3` (OWN:62-70, untraced); switched-off features still advertised (REPORT). **Judgement:** HOA Cloud and PayHOA have every incentive to screenshot an over-claim next to our guarantee-free page. Change my mind: none; this is not price.

**Q5. What the premium buys. Ruling: I cannot defend a premium on the clock or export alone. If we hold above $130, say only what works today: the 14-day / 48-hour notice windows, a deadline from checklist rows, an association-owned site, and the records-request clock that answers the 10-working-day trigger (REPORT, non-compliance section).**
- HOA Cloud's guarantee is capped ($500 per request, $5,000 attorney fees) and excluded during the trial (WEB:76), so the "guarantee gap" is thinner than $14,000 sounds; attack that, not our price. Change my mind: a firm or board volunteers a dollar value for the clock.

**Q6. Sequence. Ruling: before the first contact, send nothing late for want of a price: fix copy, remove the card, publish annual and the firm tiers (all cost zero margin). Hold only the headline self-managed number.**
- Attack on "wait for five conversations": the outreach study itself names "nothing gets sent" as the biggest risk (brief) and sets a day-7 stop rule (OUT §5). Waiting on price and shipping nothing is the delay failure. But price is also not the blocker to sending: the ask is a 15-minute conversation with no pitch (OUT §5). **Judgement:** the delay risk is real only if "wait" extends to the mechanics fixes.
- Change my mind: a lawyer rules the office-line calls unsafe (OUT §6), which moves the lead channel.

## 2. Strongest argument against my position
Holding $199 with no evidence is itself a price decision, and I attacked every alternative while defending none. With no customers, a wrong high price costs nothing pre-contract (REPORT), and a banded $79 to $129 entry would let us enter every conversation with a number a board can say yes to. Pre-committing a switch adds an unwritten rule a solo founder may never apply.

## 3. Brief errors
- "TownSq's $90 Pro plan includes digital voting at no extra charge": SS lists Pro without voting, and digital voting is an add-on at $250 per event plus $25 setup (SS, TownSq bullet).
- "$14,000 guarantee at the same $199": the guarantee is a vendor claim, excluded during trial and capped per client per year (WEB:76).
- "KindHOA's self-serve $49" is per approved community for firms, and each community keeps its own $0/$29 plan (REPORT firm table). PayHOA's $0.55 a door carries a $275 minimum (SS).
- Brief says the firm card "ends in a contact form": correct, but adding a community after the first is already self-serve (OWN:105-113).

## 4. Confidence
Q1 medium; Q2 medium; Q3 high; Q4 high; Q5 low (no willingness-to-pay evidence, REPORT limits); Q6 medium.

**Surviving option:** mechanics-plus-firm-card now, with a pre-committed banded entry price held for the conversations. It is the only path no rival's published page beats on its own terms and it spends no margin.
