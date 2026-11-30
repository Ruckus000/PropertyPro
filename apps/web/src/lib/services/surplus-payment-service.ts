/**
 * Payments that paid for nothing, and getting each one back to the resident.
 *
 * Two rules hold everywhere here:
 *  - The payment that stands is never refunded. Another payment must cover the
 *    charge, at Stripe a moment before and on our ledger under the charge's row
 *    lock. (A cancelled charge needs none.)
 *  - A request is claimed on the row before Stripe is asked, so one request is
 *    in flight per payment, and what became of it is read back from Stripe,
 *    never assumed. No transaction is held open across a Stripe call.
 */
import {
  assessmentLineItems,
  createScopedClient,
  ledgerEntries,
  paginate,
  postLedgerEntry,
  rentObligations,
  rentPayments,
  surplusPayments,
  users,
  type PaginationInput,
  type PaginatedResult,
  type ScopedClient,
  type SurplusPayment,
  type SurplusReason,
} from '@propertypro/db';
import { and, eq, inArray, ne, sql } from '@propertypro/db/filters';
import { formatErrorForLog } from '@propertypro/shared/observability';
import type Stripe from 'stripe';
import { AppError, ConflictError, NotFoundError } from '@/lib/api/errors';
import { centsToDollars } from '@/lib/finance/common';
import { lockPayable, standingPayments, type PayableRef } from '@/lib/finance/payable-ledger';
import {
  createRefund,
  deriveRefundState,
  isDisputed,
  isLive,
  listRefunds,
  readPaidCharge,
  unconfirmed,
} from '@/lib/finance/stripe-refunds';
import { readAutoRefundDuplicates, setAutoRefundDuplicates } from '@/lib/services/community-settings-service';
import { createNotificationsForEvent } from '@/lib/services/notification-service';
import { getStripeClient } from '@/lib/services/stripe-service';
import { withUnitLabel, withUnitLabels } from '@/lib/units/unit-labels';
import { formatDateOnly } from '@/lib/utils/format-date';

type SurplusRow = SurplusPayment & Record<string, unknown>;

const payableOf = (row: SurplusPayment): PayableRef => ({
  payableType: row.payableType,
  payableId: row.payableId,
  unitId: row.unitId,
});

async function readRow(scoped: ScopedClient, id: number): Promise<SurplusRow> {
  const [row] = await scoped.selectFrom<SurplusRow>(surplusPayments, {}, eq(surplusPayments.id, id));
  if (!row) throw new NotFoundError('Payment not found');
  return row;
}

async function lockRow(tx: ScopedClient, id: number): Promise<SurplusRow> {
  const [row] = await tx
    .selectFrom<SurplusRow>(surplusPayments, {}, eq(surplusPayments.id, id))
    .for('update');
  if (!row) throw new NotFoundError('Payment not found');
  return row;
}

async function findByIntent(scoped: ScopedClient, paymentIntentId: string): Promise<SurplusRow | null> {
  const [row] = await scoped.selectFrom<SurplusRow>(
    surplusPayments,
    {},
    eq(surplusPayments.paymentIntentId, paymentIntentId),
  );
  return row ?? null;
}

async function updateRow(
  tx: ScopedClient,
  id: number,
  data: Partial<SurplusPayment>,
): Promise<SurplusRow> {
  const [row] = await tx.update(surplusPayments, data, eq(surplusPayments.id, id));
  return row as SurplusRow;
}

// ── Recording ──────────────────────────────────────────────────────────────

/** Runs in the success webhook's transaction, with the ledger entry it belongs to. */
export async function recordSurplusPayment(
  tx: ScopedClient,
  communityId: number,
  input: PayableRef & {
    paymentIntentId: string;
    stripeAccountId: string | null;
    payerUserId: string;
    amountCents: number;
    stripeFeeCents: number | null;
    reason: SurplusReason;
  },
): Promise<void> {
  await tx.insert(surplusPayments, {
    ...input,
    // Decided here and never again, so turning the rule on cannot reach back.
    autoRefund: input.reason === 'duplicate' && (await readAutoRefundDuplicates(tx, communityId)),
  });
}

// ── Reading Stripe back ────────────────────────────────────────────────────

/** A payment, whether or not it is surplus. */
export interface HeldPayment extends PayableRef {
  paymentIntentId: string;
  stripeAccountId: string | null;
  payerUserId: string | null;
}

interface Applied {
  row: SurplusRow | null;
  /** Failed refunds that could not be put back yet: their `charge.refunded` is still to come. */
  behind: ReadonlySet<string>;
}

/**
 * Apply what Stripe lists for a payment: the state of its row, if it has one,
 * and the ledger, where a refund that came back is money held again.
 */
async function applyRefunds(
  communityId: number,
  payment: HeldPayment,
  refunds: readonly Stripe.Refund[],
): Promise<Applied> {
  return createScopedClient(communityId).transaction(async (tx) => {
    const charge = await lockPayable(tx, payment);
    const found = await findByIntent(tx, payment.paymentIntentId);
    let row = found ? await lockRow(tx, found.id) : null;
    if (row) {
      const current = row;
      const state = deriveRefundState(current, refunds);
      if ((Object.keys(state) as Array<keyof typeof state>).some((key) => state[key] !== current[key])) {
        row = await updateRow(tx, current.id, state);
      }
    }

    const { restoredCents, behind } = await restoreFailedRefunds(tx, payment, refunds);
    if (restoredCents > 0) {
      if (charge && charge.status !== 'paid' && charge.status !== 'waived') {
        await settleCharge(tx, payment);
      } else if (!row && charge) {
        row = await flagIfNowSurplus(tx, payment, restoredCents, charge.status);
      }
    }
    return { row, behind };
  });
}

async function applyToRow(
  communityId: number,
  row: SurplusRow,
  refunds: readonly Stripe.Refund[],
): Promise<SurplusRow> {
  return (await applyRefunds(communityId, row, refunds)).row ?? row;
}

async function restoreFailedRefunds(
  tx: ScopedClient,
  payment: HeldPayment,
  refunds: readonly Stripe.Refund[],
): Promise<{ restoredCents: number; behind: Set<string> }> {
  const behind = new Set<string>();
  const failed = refunds.filter((refund) => !isLive(refund));
  if (failed.length === 0) return { restoredCents: 0, behind };

  const entries = await tx.selectFrom<{
    entryType: string;
    amountCents: number;
    sourceId: string | null;
    metadata: Record<string, unknown>;
  }>(
    ledgerEntries,
    {
      entryType: ledgerEntries.entryType,
      amountCents: ledgerEntries.amountCents,
      sourceId: ledgerEntries.sourceId,
      metadata: ledgerEntries.metadata,
    },
    and(
      eq(ledgerEntries.unitId, payment.unitId),
      eq(ledgerEntries.sourceType, 'payment'),
      inArray(ledgerEntries.entryType, ['refund', 'adjustment']),
      sql`${ledgerEntries.metadata}->>'stripePaymentIntentId' = ${payment.paymentIntentId}`,
    ),
  );
  const restores = entries.filter((entry) => entry.metadata['stripeRefundId'] !== undefined);
  // What the ledger shows as refunded beyond what Stripe still has refunded.
  // The refund entries do not say which refund they were, so only that excess
  // can be put back.
  let excess =
    entries
      .filter((entry) => entry.entryType === 'refund')
      .reduce((sum, entry) => sum + entry.amountCents, 0)
    + restores.reduce((sum, entry) => sum + entry.amountCents, 0)
    - refunds.filter(isLive).reduce((sum, refund) => sum + refund.amount, 0);

  let restoredCents = 0;
  for (const refund of failed) {
    if (restores.some((entry) => entry.sourceId === refund.id)) continue;
    if (excess < refund.amount) {
      behind.add(refund.id);
      continue;
    }
    excess -= refund.amount;
    restoredCents += refund.amount;
    await restoreFailedRefund(tx, payment, refund);
  }
  return { restoredCents, behind };
}

async function restoreFailedRefund(
  tx: ScopedClient,
  payment: HeldPayment,
  refund: Stripe.Refund,
): Promise<void> {
  await postLedgerEntry(tx, {
    entryType: 'adjustment',
    amountCents: -refund.amount,
    description: `Refund for payable #${payment.payableId} did not go through; the payment is still held.`,
    sourceType: 'payment',
    sourceId: refund.id,
    unitId: payment.unitId,
    userId: payment.payerUserId ?? undefined,
    metadata: {
      payableType: payment.payableType,
      payableId: payment.payableId,
      stripePaymentIntentId: payment.paymentIntentId,
      stripeRefundId: refund.id,
      reason: 'refund_failed',
    },
    createdByUserId: payment.payerUserId,
  });
  if (payment.payableType !== 'rent_obligation') return;
  const [obligation] = await tx.selectFrom<{ leaseId: number }>(
    rentObligations,
    { leaseId: rentObligations.leaseId },
    eq(rentObligations.id, payment.payableId),
  );
  if (!obligation) return;
  await tx.insert(rentPayments, {
    leaseId: obligation.leaseId,
    obligationId: payment.payableId,
    unitId: payment.unitId,
    residentId: payment.payerUserId,
    amountCents: refund.amount,
    paymentMethod: null,
    externalReference: refund.id,
    notes: 'Refund did not go through; the payment is still held',
  });
}

/** The refund that reopened this charge came back, so its payment covers it again. */
async function settleCharge(tx: ScopedClient, payment: HeldPayment): Promise<void> {
  if (payment.payableType === 'assessment_line_item') {
    await tx.update(
      assessmentLineItems,
      { status: 'paid', paidAt: new Date(), paymentIntentId: payment.paymentIntentId },
      eq(assessmentLineItems.id, payment.payableId),
    );
  } else {
    await tx.update(
      rentObligations,
      { status: 'paid', paymentIntentId: payment.paymentIntentId },
      eq(rentObligations.id, payment.payableId),
    );
  }
}

/**
 * The charge was paid again, or cancelled, while this payment was thought
 * refunded. Holding it again makes it surplus, unless what paid the charge
 * since is already on the list.
 */
async function flagIfNowSurplus(
  tx: ScopedClient,
  payment: HeldPayment,
  amountCents: number,
  status: string,
): Promise<SurplusRow | null> {
  if (status !== 'waived') {
    const others = await standingPayments(tx, payment, 'ignore');
    others.delete(payment.paymentIntentId);
    const listed = await tx.selectFrom<{ paymentIntentId: string }>(
      surplusPayments,
      { paymentIntentId: surplusPayments.paymentIntentId },
      and(
        eq(surplusPayments.payableType, payment.payableType),
        eq(surplusPayments.payableId, payment.payableId),
      ),
    );
    for (const other of listed) others.delete(other.paymentIntentId);
    if (others.size === 0) return null;
  }
  const [row] = await tx.insert(surplusPayments, {
    payableType: payment.payableType,
    payableId: payment.payableId,
    unitId: payment.unitId,
    paymentIntentId: payment.paymentIntentId,
    stripeAccountId: payment.stripeAccountId,
    payerUserId: payment.payerUserId,
    amountCents,
    reason: status === 'waived' ? 'charge_cancelled' : 'duplicate',
  });
  return row as SurplusRow;
}

/** Bring a surplus payment up to date with Stripe. Null if this payment is not one. */
export async function syncSurplusPayment(
  communityId: number,
  paymentIntentId: string,
): Promise<SurplusPayment | null> {
  const row = await findByIntent(createScopedClient(communityId), paymentIntentId);
  if (!row) return null;
  return applyToRow(communityId, row, await listRefunds(getStripeClient(), row));
}

/**
 * A refund of any payment changed. If it did not go through, the money is put
 * back on the ledger and the managers are told. `behind` asks for the event to
 * be delivered again.
 */
export async function handleRefundOutcome(
  communityId: number,
  payment: HeldPayment,
  refundId: string,
): Promise<{ behind: boolean }> {
  const refunds = await listRefunds(getStripeClient(), payment);
  const { row, behind } = await applyRefunds(communityId, payment, refunds);
  const refund = refunds.find((candidate) => candidate.id === refundId);
  const superseded = row !== null && row.stripeRefundId !== null && row.stripeRefundId !== refundId;
  if (refund && !isLive(refund) && !superseded) {
    const { unitLabel } = await withUnitLabel(createScopedClient(communityId), payment);
    await notify(communityId, {
      title: 'A refund did not go through',
      body: `The $${centsToDollars(refund.amount)} refund to ${unitLabel} did not go through, so the payment is still held. ${
        row ? 'You can see why, and try again, in Payments under Refunds.' : 'Check it in your Stripe dashboard.'
      }`,
      sourceType: 'surplus_refund_failed',
      sourceId: refundId,
    });
  }
  return { behind: behind.has(refundId) };
}

/** A dispute was opened. If that payment was refunded too, the resident may be paid twice. */
export async function notifyDisputedRefund(
  communityId: number,
  paymentIntentId: string,
  disputeId: string,
): Promise<void> {
  const scoped = createScopedClient(communityId);
  const row = await findByIntent(scoped, paymentIntentId);
  if (!row || (row.status !== 'refunded' && row.status !== 'pending')) return;
  const { unitLabel } = await withUnitLabel(scoped, row);
  await notify(communityId, {
    title: 'A refunded payment is being disputed',
    body: `${unitLabel} is disputing a $${centsToDollars(row.amountCents)} payment that was already refunded, so the money could go back twice. Answer the dispute in your Stripe dashboard and include the refund.`,
    sourceType: 'surplus_disputed',
    sourceId: disputeId,
  });
}

// ── Refunding ──────────────────────────────────────────────────────────────

/** Who is asking. The automatic rule has no user. */
export type RefundRequester =
  | { method: 'manual'; actorUserId: string; requestId: string | null }
  | { method: 'automatic' };

/**
 * A request older than this with no refund at Stripe never arrived: the call
 * that made it was given up on long before.
 */
const REQUEST_LOST_AFTER_MS = 2 * 60 * 1000;

const NOT_COVERED =
  "We couldn't confirm that another payment covers this charge: it may have been refunded or disputed. Refunding this one could leave the charge unpaid, so nothing was refunded.";

/**
 * The other payments that cover this charge as Stripe has them now: not
 * refunded, even in part, and not disputed. Null when the charge is cancelled
 * and needs none.
 */
async function readCoveringPayments(
  scoped: ScopedClient,
  stripe: Stripe,
  row: SurplusRow,
): Promise<Set<string> | null> {
  if ((await readCharge(scoped, row))?.status === 'waived') return null;
  const covering = new Set<string>();
  for (const intentId of await standingPayments(scoped, payableOf(row), 'count')) {
    if (intentId === null || intentId === row.paymentIntentId) continue;
    const other = { paymentIntentId: intentId, stripeAccountId: row.stripeAccountId };
    const charge = await readPaidCharge(stripe, other);
    if (charge && charge.amount_refunded === 0 && !(await isDisputed(stripe, other, charge))) {
      covering.add(intentId);
    }
  }
  if (covering.size === 0) throw new ConflictError(NOT_COVERED);
  return covering;
}

/**
 * Take the one open request slot of this payment, or null if it is not ours to
 * take. Everything that could have changed since Stripe was read is read again,
 * under the charge's lock and then the row's.
 */
async function claim(
  communityId: number,
  row: SurplusRow,
  covering: Set<string> | null,
  by: RefundRequester,
): Promise<SurplusRow | null> {
  return createScopedClient(communityId).transaction(async (tx) => {
    const charge = await lockPayable(tx, payableOf(row));
    const current = await lockRow(tx, row.id);
    if (current.status !== 'open' && current.status !== 'failed') return null;
    if (
      by.method === 'automatic'
      && !(
        current.autoRefund
        && current.status === 'open'
        && charge?.status === 'paid'
        && (await readAutoRefundDuplicates(tx, communityId))
      )
    ) {
      return null;
    }

    if (charge?.status !== 'waived') {
      const standing = await standingPayments(tx, payableOf(row), 'count');
      // A payment whose own refund is under way covers nothing any more.
      const leaving = await tx.selectFrom<{ paymentIntentId: string }>(
        surplusPayments,
        { paymentIntentId: surplusPayments.paymentIntentId },
        and(
          eq(surplusPayments.payableType, row.payableType),
          eq(surplusPayments.payableId, row.payableId),
          inArray(surplusPayments.status, ['pending', 'refunded']),
          ne(surplusPayments.id, row.id),
        ),
      );
      for (const other of leaving) standing.delete(other.paymentIntentId);
      if (!covering || ![...covering].some((intentId) => standing.has(intentId))) {
        throw new ConflictError(NOT_COVERED);
      }
    }

    const claimed = await updateRow(tx, row.id, {
      status: 'pending',
      attempt: current.attempt + 1,
      stripeRefundId: null,
      failureReason: null,
      requestedAt: new Date(),
      requestedByUserId: by.method === 'manual' ? by.actorUserId : null,
    });
    await tx.logAudit({
      userId: by.method === 'manual' ? by.actorUserId : null,
      action: 'update',
      resourceType: 'surplus_payment',
      resourceId: String(row.id),
      oldValues: { status: current.status, attempt: current.attempt },
      newValues: {
        status: claimed.status,
        attempt: claimed.attempt,
        amountCents: row.amountCents - current.refundedCents,
        unitId: row.unitId,
        payableType: row.payableType,
        payableId: row.payableId,
        method: by.method,
      },
      metadata: { requestId: by.method === 'manual' ? by.requestId : null },
    });
    return claimed;
  });
}

/** The request in `row` moved no money. Does nothing if the row has moved on. */
async function failRequest(communityId: number, row: SurplusRow, reason: string): Promise<SurplusRow> {
  return createScopedClient(communityId).transaction(async (tx) => {
    const current = await lockRow(tx, row.id);
    if (current.status !== 'pending' || current.stripeRefundId !== null || current.attempt !== row.attempt) {
      return current;
    }
    return updateRow(tx, row.id, { status: 'failed', failureReason: reason });
  });
}

/** Read a payment's refunds from Stripe and apply them. Sends nothing. */
async function check(
  communityId: number,
  found: SurplusRow,
): Promise<{ row: SurplusRow; known: Stripe.Refund[] }> {
  const known = await listRefunds(getStripeClient(), found);
  const row = await applyToRow(communityId, found, known);
  const lost =
    row.status === 'pending'
    && row.stripeRefundId === null
    && row.requestedAt !== null
    && Date.now() - row.requestedAt.getTime() > REQUEST_LOST_AFTER_MS;
  return { row: lost ? await failRequest(communityId, row, 'not_confirmed') : row, known };
}

async function refundSurplus(
  communityId: number,
  id: number,
  by: RefundRequester,
): Promise<SurplusRow> {
  const scoped = createScopedClient(communityId);
  const found = await readRow(scoped, id);
  if (found.status === 'refunded') return found;
  if (found.stripeAccountId === null) {
    throw new ConflictError(
      "This payment was not taken by the association's own Stripe account, so it can't be refunded here. Nothing was refunded.",
    );
  }

  // Picks up a refund made in the Stripe dashboard, or one whose answer was lost.
  const { row, known } = await check(communityId, found);
  // Whoever asked was looking at a refund in progress. If it turns out to have
  // failed they must see that, and ask again, before another is sent.
  if (found.status === 'pending' || row.status === 'pending' || row.status === 'refunded') return row;

  const stripe = getStripeClient();
  const charge = await readPaidCharge(stripe, row);
  if (!charge) throw new ConflictError("Stripe has no record of this payment, so it can't be refunded here.");
  if (await isDisputed(stripe, row, charge)) {
    throw new ConflictError(
      'The resident disputed this payment with their bank, which may already be returning it. Refunding it too could pay them twice, so nothing was refunded.',
    );
  }
  const covering = await readCoveringPayments(scoped, stripe, row);
  const claimed = await claim(communityId, row, covering, by);
  if (!claimed) return readRow(scoped, id);

  const answer = await createRefund(stripe, claimed, charge);
  if (answer.kind === 'made') {
    const others = known.filter((refund) => refund.id !== answer.refund.id);
    return applyToRow(communityId, claimed, [answer.refund, ...others]);
  }
  // "Already refunded" may be a dashboard refund that landed a moment ago.
  const after = await applyToRow(communityId, claimed, await listRefunds(stripe, claimed));
  return after.status === 'pending' && after.stripeRefundId === null
    ? failRequest(communityId, claimed, answer.code)
    : after;
}

/**
 * Refund one surplus payment.
 * AUTHZ: caller MUST have verified finance admin write for `communityId`.
 */
export async function requestSurplusRefund(
  communityId: number,
  id: number,
  by: { actorUserId: string; requestId: string | null },
): Promise<SurplusPaymentItem> {
  return toItem(communityId, await refundSurplus(communityId, id, { method: 'manual', ...by }));
}

/**
 * Ask Stripe what became of a refund. Never sends one, whatever it finds.
 * AUTHZ: caller MUST have verified finance admin write for `communityId`.
 */
export async function checkSurplusRefund(communityId: number, id: number): Promise<SurplusPaymentItem> {
  const found = await readRow(createScopedClient(communityId), id);
  return toItem(communityId, (await check(communityId, found)).row);
}

/**
 * Turn the automatic rule on or off. Turning it off also releases the duplicates
 * it has not refunded yet, so turning it on again cannot pick them up.
 * AUTHZ: caller MUST have verified the root manager of `communityId`. Returns the previous value.
 */
export async function setAutomaticRefunds(communityId: number, enabled: boolean): Promise<boolean> {
  const previous = await setAutoRefundDuplicates(communityId, enabled);
  if (!enabled) {
    await createScopedClient(communityId).update(
      surplusPayments,
      { autoRefund: false },
      and(eq(surplusPayments.status, 'open'), eq(surplusPayments.autoRefund, true)),
    );
  }
  return previous;
}

// ── Notices ────────────────────────────────────────────────────────────────

const refundsPage = (communityId: number) => `/communities/${communityId}/payments?tab=refunds`;

async function notify(
  communityId: number,
  notice: { title: string; body: string; sourceType: string; sourceId: string },
): Promise<void> {
  const result = await createNotificationsForEvent(
    communityId,
    { category: 'system', actionUrl: refundsPage(communityId), priority: 'high', ...notice },
    'community_admins',
  );
  if (result.failed) {
    throw new Error('The notice to the managers could not be saved; retrying the event');
  }
}

type AutomaticOutcome =
  | { kind: 'not_asked' }
  | { kind: 'row'; row: SurplusRow }
  /** Refused by one of our own checks; a person decides. */
  | { kind: 'held'; reason: string }
  /** Stripe has not said. The event must be delivered again. */
  | { kind: 'unknown'; error: unknown };

/** Whether the rule, and not a person, asked for the refund in this row. */
const askedByRule = (row: SurplusPayment) => row.autoRefund && row.attempt > 0 && row.requestedByUserId === null;

async function refundAutomatically(communityId: number, row: SurplusRow): Promise<AutomaticOutcome> {
  if (!row.autoRefund) return { kind: 'not_asked' };
  // Whatever it came to, a person takes it from here.
  if (row.status === 'failed' || row.status === 'refunded') return { kind: 'row', row };
  if (row.status === 'open' && !(await readAutoRefundDuplicates(createScopedClient(communityId), communityId))) {
    return { kind: 'not_asked' };
  }
  try {
    const after = await refundSurplus(communityId, row.id, { method: 'automatic' });
    if (after.status === 'open') return { kind: 'not_asked' };
    if (after.status === 'pending' && after.stripeRefundId === null) {
      return { kind: 'unknown', error: unconfirmed() };
    }
    return { kind: 'row', row: after };
  } catch (err) {
    if (err instanceof ConflictError) return { kind: 'held', reason: err.message };
    if (!(err instanceof AppError)) {
      console.error('[surplus-payments] automatic refund failed', {
        surplusPaymentId: row.id,
        error: formatErrorForLog(err),
      });
    }
    return { kind: 'unknown', error: err };
  }
}

function describeOutcome(row: SurplusPayment, outcome: AutomaticOutcome): { title: string; next: string } {
  const due = row.reason === 'duplicate' ? 'Duplicate payment' : 'Payment for a cancelled charge';
  if (outcome.kind === 'row' && askedByRule(outcome.row)) {
    switch (outcome.row.status) {
      case 'refunded':
        return {
          title: `${due} refunded automatically`,
          next: 'Your automatic refund rule returned it to them in full.',
        };
      case 'pending':
        return {
          title: `${due}: automatic refund under way`,
          next: 'Your automatic refund rule is returning it. The bank has not confirmed it yet.',
        };
      default:
        return {
          title: `${due}: automatic refund failed`,
          next: `Your automatic refund rule tried to return it, but ${
            outcome.row.failureReason === 'not_confirmed' ? 'Stripe never received the request' : 'Stripe refused'
          }. You can try again in Payments under Refunds.`,
        };
    }
  }
  if (outcome.kind === 'held') {
    return {
      title: `${due}: refund due`,
      next: `It was not refunded automatically. ${outcome.reason} Review it in Payments under Refunds.`,
    };
  }
  if (outcome.kind === 'unknown') {
    return {
      title: `${due}: refund due`,
      next: 'Your automatic refund rule is returning it, but Stripe has not confirmed that yet. Check it in Payments under Refunds.',
    };
  }
  const status = outcome.kind === 'row' ? outcome.row.status : row.status;
  if (status === 'refunded') {
    return { title: `${due}: already refunded`, next: 'It has been refunded.' };
  }
  if (status === 'pending') {
    return { title: `${due}: refund under way`, next: 'A refund has been asked for and the bank has not confirmed it yet.' };
  }
  return {
    title: `${due}: refund due`,
    next:
      row.reason === 'duplicate'
        ? 'You can refund it, or have duplicates refunded automatically, in Payments under Refunds.'
        : 'You can refund it in Payments under Refunds.',
  };
}

/**
 * The last step of every delivery of a success event: refund the payment if the
 * rule says so, and tell the managers. Does nothing unless the payment is
 * surplus. Safe to repeat: the row says what is already done, and the notice's
 * unique key stops a second one. Throws when the event must be delivered again.
 */
export async function settleSurplusPayment(
  communityId: number,
  paymentIntentId: string,
): Promise<void> {
  const scoped = createScopedClient(communityId);
  const found = await findByIntent(scoped, paymentIntentId);
  if (!found) return;

  // Refunds made in Stripe before this row existed had nowhere to be written.
  let unread: unknown = null;
  let row = found;
  try {
    ({ row } = await check(communityId, found));
  } catch (err) {
    unread = err;
  }

  const outcome = await refundAutomatically(communityId, row);
  const { unitLabel } = await withUnitLabel(scoped, row);
  const { title, next } = describeOutcome(row, outcome);
  const charge = await readCharge(scoped, row);
  await notify(communityId, {
    title,
    body: `${unitLabel} paid $${centsToDollars(row.amountCents)} for a charge${
      charge ? ` due ${formatDateOnly(charge.dueDate)}` : ''
    } that ${
      row.reason === 'duplicate' ? 'was already paid' : 'had been cancelled'
    }. ${next}`,
    sourceType: 'surplus_payment',
    // A first notice that could only say "not confirmed" must not stand in the
    // way of the one that says how it ended.
    sourceId: outcome.kind === 'unknown' ? `${paymentIntentId}:unconfirmed` : paymentIntentId,
  });
  if (outcome.kind === 'unknown') throw outcome.error;
  if (unread !== null) throw unread;
}

// ── Listing ────────────────────────────────────────────────────────────────

export interface SurplusPaymentItem {
  id: number;
  unitId: number;
  unitLabel: string;
  payerName: string | null;
  /** Null when the charge itself is gone. */
  dueDate: string | null;
  amountCents: number;
  refundedCents: number;
  stripeFeeCents: number | null;
  reason: SurplusReason;
  status: SurplusPayment['status'];
  /** A request Stripe has not confirmed it received. */
  unconfirmed: boolean;
  failureReason: string | null;
  automatic: boolean;
  /** Its own dispute took the money back. */
  takenBack: boolean;
  /** The other payment is gone, so this one pays for the charge and must stay. */
  paysForCharge: boolean;
  createdAt: string;
  requestedAt: string | null;
}

interface ChargeFacts {
  [key: string]: unknown;
  status: string;
  dueDate: string;
}

async function readCharge(scoped: ScopedClient, row: SurplusPayment): Promise<ChargeFacts | null> {
  const [charge] =
    row.payableType === 'assessment_line_item'
      ? await scoped.selectFrom<ChargeFacts>(
          assessmentLineItems,
          { status: assessmentLineItems.status, dueDate: assessmentLineItems.dueDate },
          eq(assessmentLineItems.id, row.payableId),
        )
      : await scoped.selectFrom<ChargeFacts>(
          rentObligations,
          { status: rentObligations.status, dueDate: rentObligations.dueDate },
          eq(rentObligations.id, row.payableId),
        );
  return charge ?? null;
}

async function toItems(scoped: ScopedClient, rows: readonly SurplusRow[]): Promise<SurplusPaymentItem[]> {
  const labelled = await withUnitLabels(scoped, rows);
  const payerIds = [...new Set(rows.flatMap((row) => row.payerUserId ?? []))];
  const payers =
    payerIds.length === 0
      ? []
      : await scoped.selectFrom<{ id: string; fullName: string }>(
          users,
          { id: users.id, fullName: users.fullName },
          inArray(users.id, payerIds),
        );
  const names = new Map(payers.map((payer) => [payer.id, payer.fullName]));
  // ponytail: one or two queries per row. Trigger: a community has more than 100
  // surplus payments.
  return Promise.all(
    labelled.map(async (row) => {
      const charge = await readCharge(scoped, row);
      let takenBack = false;
      let paysForCharge = false;
      if (row.status === 'open' || row.status === 'failed') {
        const standing = await standingPayments(scoped, payableOf(row), 'count');
        takenBack =
          !standing.delete(row.paymentIntentId)
          && (await standingPayments(scoped, payableOf(row), 'ignore')).has(row.paymentIntentId);
        paysForCharge = !takenBack && charge?.status !== 'waived' && standing.size === 0;
      }
      return {
        id: row.id,
        unitId: row.unitId,
        unitLabel: row.unitLabel,
        payerName: row.payerUserId ? (names.get(row.payerUserId) ?? null) : null,
        dueDate: charge?.dueDate ?? null,
        amountCents: row.amountCents,
        refundedCents: row.refundedCents,
        stripeFeeCents: row.stripeFeeCents,
        reason: row.reason,
        status: row.status,
        unconfirmed: row.status === 'pending' && row.stripeRefundId === null,
        failureReason: row.failureReason,
        automatic: askedByRule(row),
        takenBack,
        paysForCharge,
        createdAt: row.createdAt.toISOString(),
        requestedAt: row.requestedAt?.toISOString() ?? null,
      };
    }),
  );
}

async function toItem(communityId: number, row: SurplusRow): Promise<SurplusPaymentItem> {
  const [item] = await toItems(createScopedClient(communityId), [row]);
  return item!;
}

/** AUTHZ: caller MUST have verified the manager tier with finance read for `communityId`. */
export async function listSurplusPayments(
  communityId: number,
  page: PaginationInput,
): Promise<PaginatedResult<SurplusPaymentItem>> {
  const scoped = createScopedClient(communityId);
  const result = await paginate(scoped, surplusPayments, page);
  return {
    data: await toItems(scoped, result.data as SurplusRow[]),
    pagination: result.pagination,
  };
}
