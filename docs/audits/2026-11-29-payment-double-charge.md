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

## PR 2: refund and the automatic rule

The owner's decisions. 2026-11-29: "Notify the manager when this first happens and give them the
option to refund that payment and/or set an automatic refund rule." 2026-11-30: PropertyPro's own fee
goes back to the association; only the root manager may change the rule, while any finance manager may
refund one payment; a `surplus_payments` table holds the state of each refund.

**What it does.** Every flagged payment is a row on Payments → Refunds. A refund returns all that is
left of the payment, from the connected account that took it. Stripe keeps its processing fee, which the
association pays.

| Status | Meaning |
|---|---|
| open | Not refunded. If no other payment covers the charge any more, or its own dispute took the money back, the screen says so and offers no refund. |
| pending, no refund id | Asked for; Stripe has not confirmed. After two minutes with no refund at Stripe it becomes failed. |
| pending, refund id | The bank has it. |
| refunded | Stripe says it went through. |
| failed | Stripe refused it, or the bank sent it back (Stripe can say so after "succeeded"). The ledger holds the money again, and it can be tried again. |

**The payment that stands is never refunded.** Before a request: this payment is not disputed, and some
other payment for the charge is, at Stripe now, neither refunded (even in part) nor disputed. Then, under
the charge's row lock and the row's: that payment still stands on our ledger and has no refund of its own
under way. A cancelled charge needs no other payment.

**One refund.** A request is claimed on the row, with its audit entry, in one transaction before Stripe is
asked, so one is in flight per payment. Its idempotency key names the payment and the attempt. No retry
re-sends a request: a lost answer is looked up in Stripe's list of refunds, and a new attempt repeats every
check. "Check with Stripe" only reads. Stripe itself refuses to return more than it took.

**A refund that comes back.** For any payment, surplus or not, a refund the bank returns is put back on the
ledger and the managers are told. If the refund had reopened the charge, the charge is paid again; if
someone has paid it since, the payment is flagged as surplus (the rule never touches that one).

**The rule** (`communities.community_settings.autoRefundDuplicatePayments`) is off by default. It is read in
the transaction that records the payment and stamped on the row, so turning it on never reaches back, and
read again before refunding, so turning it off stops it (and releases the rows it had not refunded yet). It never refunds a payment for a cancelled charge
and never retries by itself after Stripe refuses.

**Managers are told** of every flagged payment (the notice says what the rule did, if it is on), of every
refund that did not go through, and of a dispute opened on a payment already refunded.

Known limits:

- A resident can dispute a payment after it was refunded (bank payments for up to 60 days, cards for
  longer), which can pay them twice. The rule's confirmation says so. A disputed payment is never refunded
  here, but a later dispute cannot be prevented.
- Stripe may refuse a second refund after the bank sent the first one back. The row stays failed, and the
  money has to go back another way; there is no "returned another way" button yet.
- A refund started in the Stripe dashboard between our check and our request is not seen.
- A community whose plan no longer includes finance, or whose subscription lapsed, cannot open the Refunds
  screen and refunds in its own Stripe dashboard.
- A resident can also dispute the payment that stands, after the duplicate was refunded, and end up having
  paid nothing. That is the same as disputing a single payment.
- Payments flagged by PR 1 (live since 2026-11-30) before this code shipped have no row. Run this before
  applying `0107`, and refund anything it lists from the Stripe dashboard:
  `select community_id, unit_id, source_id, amount_cents from ledger_entries where metadata->>'refundDue' = 'true' and deleted_at is null;`

Migration `0107` adds `surplus_payments` (expand-only). Apply it to production before merging. The Connect
webhook must also subscribe to `refund.updated` and `refund.failed` (`docs/runbooks/stripe-live-cutover.md`).

## Left out, read in the code and not reproduced

- A rent row's Pay Now sends the rent id as `lineItemId` with no `payableType`.
- Late fees still applied while a bank payment was clearing. Fixed in the payment-fee follow-up, which also removed PropertyPro's application fee.
- A payment fully refunded before its success webhook is handled gets a refund entry and no payment entry.
- Refunding a fine's charge leaves the violation fine marked paid.
