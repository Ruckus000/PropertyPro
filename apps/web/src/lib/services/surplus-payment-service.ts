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
  listRefunds,
  readPaidCharge,
  unconfirmed,
} from '@/lib/finance/stripe-refunds';
import { readAutoRefundDuplicates } from '@/lib/services/community-settings-service';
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

/**
 * Apply what Stripe lists. Also puts back on the ledger any refund that came
 * back from the bank. `ledgerBehind` means a refund failed whose own
 * `charge.refunded` has not been posted yet, so there is nothing to put back.
 */
async function applyRefunds(
  communityId: number,
  row: SurplusRow,
  refunds: readonly Stripe.Refund[],
): Promise<{ row: SurplusRow; ledgerBehind: boolean }> {
  return createScopedClient(communityId).transaction(async (tx) => {
    const payable = payableOf(row);
    await lockPayable(tx, payable);
    const current = await lockRow(tx, row.id);
    const state = deriveRefundState(current, refunds);
    const changed = (Object.keys(state) as Array<keyof typeof state>).some(
      (key) => state[key] !== current[key],
    );
    const updated = changed ? await updateRow(tx, row.id, state) : current;

    let ledgerBehind = false;
    for (const refund of refunds) {
      if (refund.status !== 'failed' && refund.status !== 'canceled') continue;
      if (!(await restoreFailedRefund(tx, current, refund))) ledgerBehind = true;
    }
    return { row: updated, ledgerBehind };
  });
}

/** False when the refund this would undo is not on the ledger yet. */
async function restoreFailedRefund(
  tx: ScopedClient,
  row: SurplusRow,
  refund: Stripe.Refund,
): Promise<boolean> {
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
      eq(ledgerEntries.unitId, row.unitId),
      eq(ledgerEntries.sourceType, 'payment'),
      inArray(ledgerEntries.entryType, ['refund', 'adjustment']),
      sql`${ledgerEntries.metadata}->>'stripePaymentIntentId' = ${row.paymentIntentId}`,
    ),
  );
  const restores = entries.filter((entry) => entry.metadata['stripeRefundId'] !== undefined);
  if (restores.some((entry) => entry.sourceId === refund.id)) return true;

  const postedCents = entries
    .filter((entry) => entry.entryType === 'refund')
    .reduce((sum, entry) => sum + entry.amountCents, 0);
  const restoredCents = restores.reduce((sum, entry) => sum - entry.amountCents, 0);
  if (postedCents - restoredCents < refund.amount) return false;

  await postLedgerEntry(tx, {
    entryType: 'adjustment',
    amountCents: -refund.amount,
    description: `Refund for payable #${row.payableId} did not go through; the payment is still held.`,
    sourceType: 'payment',
    sourceId: refund.id,
    unitId: row.unitId,
    userId: row.payerUserId ?? undefined,
    metadata: {
      payableType: row.payableType,
      payableId: row.payableId,
      stripePaymentIntentId: row.paymentIntentId,
      stripeRefundId: refund.id,
      reason: 'refund_failed',
    },
    createdByUserId: row.payerUserId,
  });
  if (row.payableType === 'rent_obligation') {
    const [obligation] = await tx.selectFrom<{ leaseId: number }>(
      rentObligations,
      { leaseId: rentObligations.leaseId },
      eq(rentObligations.id, row.payableId),
    );
    if (obligation) {
      await tx.insert(rentPayments, {
        leaseId: obligation.leaseId,
        obligationId: row.payableId,
        unitId: row.unitId,
        residentId: row.payerUserId,
        amountCents: refund.amount,
        paymentMethod: null,
        externalReference: refund.id,
        notes: 'Refund did not go through; the payment is still held',
      });
    }
  }
  return true;
}

/** A refund event's own work: bring the row, if this payment has one, up to date. */
export async function syncSurplusPayment(
  communityId: number,
  paymentIntentId: string,
): Promise<{ row: SurplusRow; ledgerBehind: boolean } | null> {
  const row = await findByIntent(createScopedClient(communityId), paymentIntentId);
  if (!row) return null;
  return applyRefunds(communityId, row, await listRefunds(getStripeClient(), row));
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
  for (const intentId of await standingPayments(scoped, payableOf(row))) {
    if (intentId === null || intentId === row.paymentIntentId) continue;
    const charge = await readPaidCharge(stripe, {
      paymentIntentId: intentId,
      stripeAccountId: row.stripeAccountId,
    });
    if (charge && !charge.disputed && charge.amount_refunded === 0) covering.add(intentId);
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
      const standing = await standingPayments(tx, payableOf(row));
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

async function refundSurplus(
  communityId: number,
  id: number,
  by: RefundRequester,
): Promise<SurplusRow> {
  const scoped = createScopedClient(communityId);
  const found = await readRow(scoped, id);
  if (found.status === 'refunded') return found;

  const stripe = getStripeClient();
  const known = await listRefunds(stripe, found);
  // Picks up a refund made in the Stripe dashboard, or one whose answer was lost.
  const { row } = await applyRefunds(communityId, found, known);
  if (row.status === 'pending' || row.status === 'refunded') {
    const lost =
      row.status === 'pending'
      && row.stripeRefundId === null
      && row.requestedAt !== null
      && Date.now() - row.requestedAt.getTime() > REQUEST_LOST_AFTER_MS;
    return lost ? failRequest(communityId, row, 'not_confirmed') : row;
  }

  const charge = await readPaidCharge(stripe, row);
  if (!charge) throw new ConflictError("Stripe has no record of this payment, so it can't be refunded here.");
  if (charge.disputed) {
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
    return (await applyRefunds(communityId, claimed, [answer.refund, ...others])).row;
  }
  // "Already refunded" may be a dashboard refund that landed a moment ago.
  const { row: after } = await applyRefunds(communityId, claimed, await listRefunds(stripe, claimed));
  return after.status === 'pending' && after.stripeRefundId === null
    ? failRequest(communityId, claimed, answer.code)
    : after;
}

/**
 * Refund one surplus payment, or check on a refund already asked for.
 * AUTHZ: caller MUST have verified finance admin write for `communityId`.
 */
export async function requestSurplusRefund(
  communityId: number,
  id: number,
  by: { actorUserId: string; requestId: string | null },
): Promise<SurplusPaymentItem> {
  const row = await refundSurplus(communityId, id, { method: 'manual', ...by });
  const [item] = await toItems(createScopedClient(communityId), [row]);
  return item!;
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

/** Tell the managers a refund did not go through. Once per refund. Throws if it cannot be saved. */
export async function notifyRefundFailed(
  communityId: number,
  row: SurplusPayment,
  sourceId: string,
): Promise<void> {
  const { unitLabel } = await withUnitLabel(createScopedClient(communityId), row);
  await notify(communityId, {
    title: 'A refund did not go through',
    body: `The $${centsToDollars(row.amountCents - row.refundedCents)} refund to ${unitLabel} did not go through. You can see why, and try again, in Payments under Refunds.`,
    sourceType: 'surplus_refund_failed',
    sourceId,
  });
}

type AutomaticOutcome =
  | { kind: 'not_asked' }
  | { kind: 'row'; row: SurplusRow }
  /** Refused by one of our own checks; a person decides. */
  | { kind: 'held'; reason: string }
  /** Stripe has not said. The event must be delivered again. */
  | { kind: 'unknown'; error: unknown };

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
  if (outcome.kind === 'row') {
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
          next: 'Your automatic refund rule tried to return it and Stripe refused. You can try again in Payments under Refunds.',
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
  if (row.status === 'refunded') {
    return { title: `${due}: already refunded`, next: 'It has been refunded.' };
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
  const row = await findByIntent(scoped, paymentIntentId);
  if (!row) return;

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
    sourceId: paymentIntentId,
  });
  // The first notice said "not confirmed yet"; this one says how it ended.
  if (outcome.kind === 'row' && outcome.row.failureReason === 'not_confirmed') {
    await notifyRefundFailed(communityId, outcome.row, `${row.id}-${outcome.row.attempt}`);
  }
  if (outcome.kind === 'unknown') throw outcome.error;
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
  return Promise.all(
    labelled.map(async (row) => {
      const charge = await readCharge(scoped, row);
      let paysForCharge = false;
      if ((row.status === 'open' || row.status === 'failed') && charge?.status !== 'waived') {
        const standing = await standingPayments(scoped, payableOf(row));
        standing.delete(row.paymentIntentId);
        paysForCharge = standing.size === 0;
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
        automatic: row.autoRefund && row.attempt > 0 && row.requestedByUserId === null,
        paysForCharge,
        createdAt: row.createdAt.toISOString(),
        requestedAt: row.requestedAt?.toISOString() ?? null,
      };
    }),
  );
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
