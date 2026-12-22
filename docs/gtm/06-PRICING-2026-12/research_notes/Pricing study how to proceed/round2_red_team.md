# Round 2: red team / competitor strategist

## 1. Concessions
- **Myself, on the records log.** My round 1 Q5 listed "the records-request clock" among things that "work today". The judge's fact 2 says it does not exist. Withdrawn. I also missed that the home page tile ("Request #114 received, 6 days left", `product-section.tsx:66-74`) is itself an over-claim, worse than the three I flagged because it is the lead feature. It joins the Q4 deletions.
- **Product engineer** (`round1_product_engineer.md`, Q3 and table): card-less trial is medium-large with live-Stripe risk (`webhooks/stripe/route.ts:616-645` has no trial-end or missing-payment-method case). I called the card "costs nothing in margin to remove". Wrong on build cost. D2: keep the card, soften the copy, revisit on an abandonment signal. Annual at signup is small and stays.
- **Claims-risk** (`round1_claims_risk.md`, Q5): do not match the guarantee; sell evidence. Agreed, but only once the evidence exists.

## 2. Where I hold
**The consensus ("hold $199, wait for a trigger") has an unfalsifiable trigger.** The stop rule needs 3 of the first 5 conversations to name price. Boards do not take calls from strangers; the only board channel is posted letters (founder, `round1_founder_economics.md` Q1). If a $199 sticker means conversations never happen, the trigger never fires and "hold" is permanent by default. The pricing strategist concedes this in their own strongest counter (`round1_pricing_strategist.md`, last section). Fix: the first letter and first call state a number, and the fallback is pre-committed in writing now, with a date (day 21 with fewer than 3 replies from boards switches on the fallback). No build is needed to write that down.

**D1: banded $79–$129 is the right fallback shape, but not the right first build.** Against flat $99 (strategist, founder): flat $99 is still above PayHOA at 25 to 50 units and I stand by that. But banding costs a large build (engineer, table). So the pre-committed fallback is flat $99 in code, quoted verbally as bands. I concede the build point to the engineer and hold the shape.

**D4: attack on every expert who leaned on the records log.** The founder (`round1_founder_economics.md` Q5) listed "records-request log" as shipped. The board volunteer and claims-risk anchor the premium on the 10-working-day clock (`round1_board_volunteer.md` Q5; `round1_claims_risk.md` Q5). That is a statutory exposure the product does not yet address. Selling it is an unbuilt-feature claim. Rebuttal: the premium story today is the 30-day posting clock and 14-day/48-hour notice windows only, and they are "level, not unique" (REPORT). So **no premium claim at $199 until the log ships.** Building it before outreach is a weeks-long delay against the day-7 stop rule (OUT §5): never before outreach. After outreach, only if two buyers raise records requests unprompted.

**D3: publishing the ladder helps only if the page shows the arithmetic.** $159.20 a community beside KindHOA $49 and PayHOA $0.55 a door will lose a spreadsheet. Publish it, but quote the whole-portfolio figure and do not claim cheaper.

**D5: nothing blocks the first send except the copy deletions.** Annual-at-signup, the firm sheet and the card are all non-blocking. I narrow my Q6 round-1 list: copy plus the records tile first, the rest in week 2.

## 3. Final rulings
- Q1: list $199/$349; fallback flat $99, dated trigger, written now.
- Q2: publish the ladder with whole-portfolio arithmetic; no self-serve firm front door yet.
- Q3: keep the card, soften the wording; annual at signup; 30 days.
- Q4: delete now, including the records-request tile.
- Q5: no premium claim until the log is built.
- Q6: copy deletions only.
- D1 flat $99 (shape banded verbally). D2 keep card. D3 publish, with arithmetic. D4 build after outreach, if asked for; drop the premium claim meanwhile. D5 copy only.
