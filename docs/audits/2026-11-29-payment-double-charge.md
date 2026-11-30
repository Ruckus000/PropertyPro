# Paying one charge twice online (2026-11-29)

## What was wrong

Measured on `main` `4b9d2d8fa` with real Postgres and an in-memory Stripe
(`apps/web/__tests__/integration/payment-double-charge.integration.test.ts`): 25 cases failed
and 6 controls passed. For both assessment charges and rent:

1. Cancel and reopen, two tabs, or two owners of one unit: both forms could be paid.
2. While a bank payment was clearing, or before the success webhook arrived, a second form opened.
3. After a late fee was added, the older and smaller form could still be paid.
4. A second success overwrote the row and posted a second payment, unmarked.
5. Refunding either of two payments reopened the charge while the other stood.
6. One payment under two Stripe event ids was posted twice.
7. A payment for a cancelled charge flipped it to paid.

No live Stripe, production database or `.env.local` was used.

## PR 1: prevention, honest recording, manager notice

- **One live PaymentIntent per charge.** The row holds the only intent whose client secret anyone may
  have. An open one is reused (same payer, same amount) or canceled; one whose money is moving refuses.
- **Compare-and-swap** on the row decides between simultaneous requests. The loser's secret never
  left the server. No Stripe idempotency key (a replayed response could name a canceled intent) and
  no row lock across the network.
- **Surplus money** (charge already paid, or cancelled) is posted in full with `refundDue` and
  `surplusReason` in the ledger entry's metadata. The charge is left alone and managers get an in-app
  notice, once per payment, on every surplus payment.
- **A refund reopens a charge only when no other payment for it stands.**
- **Statement rows** get `paymentProcessing`, read live from Stripe for owed rows that have an intent.

What the resident sees:

| Situation | Response |
|---|---|
| Bank payment clearing | 409, "already processing ... You don't need to pay again." |
| Paid, webhook not here yet | 409, "We've received a payment for this charge and are recording it." |
| Another request keeps changing the charge | 409, "try again in a minute" |
| Stripe slow or down, opening a payment | 503, "we haven't started a new one. You have not been charged." |
| Stripe slow or down, reading the statement | It loads, with no row marked (2.5 s limit per lookup, in parallel) |

Two owners of one unit: the form opened last works and the earlier one stops.

Migration `0106` adds `rent_obligations.payment_intent_id` (nullable, expand-only). Apply it to
production before merging.

## PR 2: refund and the automatic rule (not built)

The owner's decision, 2026-11-29: "Notify the manager when this first happens and give them the
option to refund that payment and/or set an automatic refund rule." Payments on a cancelled charge
are flagged and can be refunded by hand, but stay outside the automatic rule.

## Left out, read in the code and not reproduced

- A rent row's Pay Now sends the rent id as `lineItemId` with no `payableType`.
- Late fees still apply while a bank payment is clearing.
- A payment fully refunded before its success webhook is handled gets a refund entry and no payment entry.
- Refunding a fine's charge leaves the violation fine marked paid.
