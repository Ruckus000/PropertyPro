/**
 * Asking Stripe about, and for, the refund of a surplus payment.
 *
 * A refund is only ever "all that is left of this payment": no amount is sent,
 * and Stripe itself refuses to give back more than it took.
 */
import type { SurplusPayment } from '@propertypro/db';
import { formatErrorForLog } from '@propertypro/shared/observability';
import type Stripe from 'stripe';
import { AppError } from '@/lib/api/errors';

const TIMEOUT_MS = 8_000;
/** A refund request is given longer: giving up on one leaves its outcome unknown. */
const REFUND_TIMEOUT_MS = 20_000;

export type RefundTarget = Pick<SurplusPayment, 'paymentIntentId' | 'stripeAccountId'>;

function options(target: RefundTarget, timeout = TIMEOUT_MS) {
  return {
    ...(target.stripeAccountId ? { stripeAccount: target.stripeAccountId } : {}),
    timeout,
    maxNetworkRetries: 0,
  };
}

function field(err: unknown, key: 'type' | 'code'): string | undefined {
  const value = typeof err === 'object' && err !== null ? (err as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value : undefined;
}

/** Stripe could not be asked, and nothing was started. */
function unreachable(err: unknown): AppError {
  console.error('[stripe-refunds] Stripe could not be reached', { error: formatErrorForLog(err) });
  return new AppError(
    "We couldn't reach Stripe, so no refund was started. Please try again in a few minutes.",
    503,
    'REFUND_STATUS_UNAVAILABLE',
  );
}

/** The refund was asked for and Stripe's answer never came. */
export function unconfirmed(): AppError {
  return new AppError(
    "Stripe didn't confirm this refund, so it may or may not have gone through. Check it again in a few minutes. It will not be refunded twice.",
    503,
    'REFUND_UNCONFIRMED',
  );
}

/** Every refund of this payment, newest first. */
export async function listRefunds(stripe: Stripe, target: RefundTarget): Promise<Stripe.Refund[]> {
  try {
    const page = await stripe.refunds.list(
      { payment_intent: target.paymentIntentId, limit: 100 },
      options(target),
    );
    return page.data;
  } catch (err) {
    throw unreachable(err);
  }
}

/** A payment's charge as Stripe has it now, or null if it took no money. */
export async function readPaidCharge(
  stripe: Stripe,
  target: RefundTarget,
): Promise<Stripe.Charge | null> {
  try {
    const intent = await stripe.paymentIntents.retrieve(
      target.paymentIntentId,
      { expand: ['latest_charge'] },
      options(target),
    );
    const charge = intent.latest_charge;
    return intent.status === 'succeeded' && charge !== null && typeof charge !== 'string' ? charge : null;
  } catch (err) {
    if (field(err, 'code') === 'resource_missing') return null;
    throw unreachable(err);
  }
}

/** What ends a dispute with the money still the association's. */
const DISPUTE_OVER: ReadonlySet<string> = new Set(['won', 'warning_closed']);

/**
 * Whether the bank is taking this payment back, or has. Stripe's `disputed` flag
 * stays set after a dispute is won, so the disputes themselves decide.
 */
export async function isDisputed(
  stripe: Stripe,
  target: RefundTarget,
  charge: Stripe.Charge,
): Promise<boolean> {
  if (!charge.disputed) return false;
  try {
    const { data } = await stripe.disputes.list(
      { payment_intent: target.paymentIntentId, limit: 100 },
      options(target),
    );
    return data.length === 0 || data.some((dispute) => !DISPUTE_OVER.has(dispute.status));
  } catch (err) {
    throw unreachable(err);
  }
}

/** Marks a refund as the one this request asked for. */
export const REFUND_MARK = 'surplusRefund';
export const refundMark = (row: Pick<SurplusPayment, 'id' | 'attempt'>) => `${row.id}-${row.attempt}`;

export type RefundAnswer =
  | { kind: 'made'; refund: Stripe.Refund }
  /** Stripe said no: no money moved. */
  | { kind: 'refused'; code: string };

/** Throws `unconfirmed()` when Stripe gave no answer, so what it did is unknown. */
export async function createRefund(
  stripe: Stripe,
  row: SurplusPayment,
  charge: Stripe.Charge,
): Promise<RefundAnswer> {
  try {
    const refund = await stripe.refunds.create(
      {
        payment_intent: row.paymentIntentId,
        ...(row.reason === 'duplicate' ? { reason: 'duplicate' as const } : {}),
        // PropertyPro takes no fee now. A charge that carried one gives it back
        // to the association; Stripe refuses the flag on a charge without one.
        ...((charge.application_fee_amount ?? 0) > 0 ? { refund_application_fee: true } : {}),
        metadata: { [REFUND_MARK]: refundMark(row) },
      },
      {
        ...options(row, REFUND_TIMEOUT_MS),
        idempotencyKey: `surplus-refund-${row.paymentIntentId}-${row.attempt}`,
      },
    );
    return { kind: 'made', refund };
  } catch (err) {
    const type = field(err, 'type');
    const code = field(err, 'code');
    console.error('[stripe-refunds] refund request failed', {
      surplusPaymentId: row.id,
      type,
      code,
      error: formatErrorForLog(err),
    });
    if (
      type === 'StripeInvalidRequestError'
      || type === 'StripeCardError'
      || type === 'StripePermissionError'
      || type === 'StripeAuthenticationError'
    ) {
      return { kind: 'refused', code: code ?? 'refused' };
    }
    throw unconfirmed();
  }
}

export interface RefundState {
  status: SurplusPayment['status'];
  stripeRefundId: string | null;
  failureReason: string | null;
  refundedCents: number;
}

export const isLive = (refund: Stripe.Refund) => refund.status !== 'failed' && refund.status !== 'canceled';

/**
 * What a surplus payment's refund has come to, from everything Stripe lists for
 * it. Two reads of Stripe can be applied in the wrong order, so a list older than
 * the row changes nothing.
 */
export function deriveRefundState(row: SurplusPayment, refunds: readonly Stripe.Refund[]): RefundState {
  const { status, stripeRefundId, failureReason } = row;
  // A list older than the row: it lacks the refund the row names, or shows it in
  // a state it has since left (pending → succeeded → failed, never back).
  const own = refunds.find((refund) => refund.id === stripeRefundId);
  const older =
    own === undefined
    || (status === 'failed' && isLive(own))
    || (status === 'refunded' && isLive(own) && own.status !== 'succeeded');
  if (stripeRefundId !== null && older) {
    return { status, stripeRefundId, failureReason, refundedCents: row.refundedCents };
  }

  const live = refunds.filter(isLive);
  const refundedCents = live.reduce((sum, refund) => sum + refund.amount, 0);

  if (refundedCents >= row.amountCents) {
    const latest = live[0]!;
    const settled = live.every((refund) => refund.status === 'succeeded');
    return {
      status: settled ? 'refunded' : 'pending',
      stripeRefundId: latest.id,
      failureReason: null,
      refundedCents,
    };
  }

  const failed = refunds.find(
    (refund) =>
      !isLive(refund)
      && (refund.id === row.stripeRefundId
        || (row.status === 'pending' && refund.metadata?.[REFUND_MARK] === refundMark(row))
        // Several refunds made it whole; one of them came back.
        || (row.stripeRefundId !== null && (row.status === 'pending' || row.status === 'refunded'))),
  );
  if (failed) {
    return {
      status: 'failed',
      stripeRefundId: failed.id,
      failureReason: failed.failure_reason ?? 'unknown',
      refundedCents,
    };
  }
  return { status, stripeRefundId, failureReason, refundedCents };
}
