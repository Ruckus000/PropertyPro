# Round two: rebuttal

All seven round-one positions are in `round1_*.md` in this folder. Read all seven, then argue.

## New facts the judge established after round one

1. **The brief contained a planted error.** "TownSq's $90 Pro plan includes digital voting at no
   extra charge" is false: voting is a $250-per-event add-on plus $25 setup
   (`self_serve_platforms.md`). Two of seven experts caught it. Discard any reasoning built on it.
2. **The records-request log does not exist.** The marketing home page shows a tile "Records
   requests, logged — A timestamp, an owner, and a clock on the duty" with "Request #114 received,
   6 days left" (`apps/web/src/components/marketing/product-section.tsx:66-74`), and the FAQ leans
   on the records-request exposure (`faq-section.tsx:14`). The judge found no records-request table
   in `packages/db/src/schema/`, no `/api/v1/` route for it, and no service. Several round-one
   positions proposed it as the premium hook. Treat it as **advertised but not built** unless you
   find code that proves otherwise (cite it).
3. The "firm cannot sign up by itself" framing is partly wrong (firm insider): a firm can sign up
   one community and then add more through the add-community checkout (`add-community-access.ts`).
   What is missing is a front door and a published price.

## The live disputes (address every one that touches your discipline)

- **D1. Fallback price.** Most hold $199/$349 until a trigger (3 of the first 5 conversations
  name price). The fallback differs: flat $99 Essentials (pricing strategist, founder), banded
  $79–$129 (red team), free entry plus $79–$99 (board volunteer). Which, and why?
- **D2. The card on the trial.** Drop it (strategist, board, red team; firm pilots per insider) vs.
  keep it (founder, claims-risk with clearer wording, engineer: the Stripe webhook has no
  trial-end / missing-payment-method handling, `webhooks/stripe/route.ts:616-645`). Who is right
  given the build cost and the $0 budget?
- **D3. Firm price unit.** Per community with the 10/15/20% ladder (most) vs. per door (board
  volunteer). Our best firm rate is $159.20 a community against KindHOA's $49 and PayHOA's
  $0.55 a door: does publishing the ladder help or hurt?
- **D4. The premium story** now that the records-request log is not built. Build it before
  outreach, after, or never? Or drop the premium claim?
- **D5. What blocks the first send.** Everyone agrees copy fixes first. Is anything else
  (firm price sheet, annual billing, card change, records-request feature) worth delaying the first
  contact for?

## Your output

At most 500 words, to `round2_<your role>.md` in this folder:
1. Where you concede, to whom, and why (cite their file).
2. Where you hold, and the strongest rebuttal to whoever disagrees with you (cite their file).
3. Your final one-line ruling on Q1–Q6 and on D1–D5.
Same rules of argument as the first brief.
