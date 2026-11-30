/**
 * Reading a charge's current PaymentIntent, so a second one is never handed out
 * while the first can still take money.
 *
 * Every rule here leans on Stripe's own state machine: a PaymentIntent can be
 * charged once, and a canceled one never. Anything that cannot be confirmed
 * refuses; only `readIntentForDisplay`, which decides nothing, may shrug.
 */
import { formatErrorForLog } from '@propertypro/shared/observability';
import type Stripe from 'stripe';
import { AppError, ConflictError } from '@/lib/api/errors';

/** Waiting longer than this for Stripe is treated as "could not check". */
const GUARD_TIMEOUT_MS = 8_000;
/** A statement must not wait on Stripe for longer than this. */
const DISPLAY_TIMEOUT_MS = 2_500;

const OPEN_STATUSES: readonly Stripe.PaymentIntent.Status[] = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
];

function stripeErrorCode(err: unknown): unknown {
  return typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
}

/** Stripe did not answer, so whether money is moving is unknown. */
function unavailable(err: unknown): AppError {
  console.error('[payment-intent-guard] Stripe could not be reached', {
    error: formatErrorForLog(err),
  });
  return new AppError(
    "We couldn't check whether a payment for this charge is already under way, so we haven't started a new one. You have not been charged. Please try again in a few minutes.",
    503,
    'PAYMENT_STATUS_UNAVAILABLE',
  );
}

/** The resident can still submit, or resubmit, this intent. */
export function isIntentOpen(intent: Stripe.PaymentIntent): boolean {
  return OPEN_STATUSES.includes(intent.status);
}

/**
 * Money is moving or has moved on this intent: a bank debit is clearing, or it
 * succeeded and has not been given back in full. Needs `latest_charge` expanded.
 */
export function isIntentInFlight(intent: Stripe.PaymentIntent): boolean {
  if (intent.status === 'processing' || intent.status === 'requires_capture') return true;
  if (intent.status !== 'succeeded') return false;
  const charge = intent.latest_charge;
  if (charge === null || typeof charge === 'string') return true;
  return charge.amount_refunded < charge.amount;
}

export function assertNoPaymentInFlight(intent: Stripe.PaymentIntent): void {
  if (!isIntentInFlight(intent)) return;
  if (intent.status === 'succeeded') {
    throw new ConflictError(
      "We've received a payment for this charge and are recording it. Please check back in a few minutes. You don't need to pay again.",
    );
  }
  throw new ConflictError(
    "A payment for this charge is already processing. Bank payments can take several business days to clear. You don't need to pay again.",
  );
}

/** The charge's current intent, or null if its account no longer has it. Refuses if Stripe cannot say. */
export async function readIntentOrRefuse(
  stripe: Stripe,
  id: string,
  stripeAccount: string,
): Promise<Stripe.PaymentIntent | null> {
  try {
    return await stripe.paymentIntents.retrieve(
      id,
      { expand: ['latest_charge'] },
      { stripeAccount, timeout: GUARD_TIMEOUT_MS, maxNetworkRetries: 0 },
    );
  } catch (err) {
    // ponytail: an intent made on a since-replaced Stripe account, or on the
    // platform account before direct charges, reads as missing, so it neither
    // blocks nor is canceled; paying it is still flagged as surplus. Trigger: a community that
    // has taken payments is allowed to connect a different Stripe account.
    if (stripeErrorCode(err) === 'resource_missing') return null;
    throw unavailable(err);
  }
}

/** As above, for display: null whenever Stripe is slow, down or has no such intent. */
export async function readIntentForDisplay(
  stripe: Stripe,
  id: string,
  stripeAccount: string,
): Promise<Stripe.PaymentIntent | null> {
  try {
    return await stripe.paymentIntents.retrieve(
      id,
      { expand: ['latest_charge'] },
      { stripeAccount, timeout: DISPLAY_TIMEOUT_MS, maxNetworkRetries: 0 },
    );
  } catch {
    return null;
  }
}

/**
 * Cancel an intent read as open. False when it is no longer in a cancelable
 * state (the resident submitted it meanwhile, or another request canceled it):
 * the caller must read it again before deciding anything.
 */
export async function cancelOpenIntent(
  stripe: Stripe,
  id: string,
  /** Null only for an intent on the platform account. */
  stripeAccount: string | null,
): Promise<boolean> {
  try {
    await stripe.paymentIntents.cancel(
      id,
      { cancellation_reason: 'abandoned' },
      {
        ...(stripeAccount ? { stripeAccount } : {}),
        timeout: GUARD_TIMEOUT_MS,
        maxNetworkRetries: 0,
      },
    );
    return true;
  } catch (err) {
    if (stripeErrorCode(err) === 'payment_intent_unexpected_state') return false;
    throw unavailable(err);
  }
}

export async function createGuardedIntent(
  stripe: Stripe,
  params: Stripe.PaymentIntentCreateParams,
  stripeAccount: string,
): Promise<Stripe.PaymentIntent> {
  try {
    return await stripe.paymentIntents.create(params, { stripeAccount, timeout: GUARD_TIMEOUT_MS });
  } catch (err) {
    // A 4xx (an amount below Stripe's minimum, a restricted account) is a real
    // answer and keeps its own handling. Only "no answer" becomes a 503.
    const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined;
    if (type === 'StripeConnectionError' || type === 'StripeAPIError' || type === 'StripeRateLimitError') {
      throw unavailable(err);
    }
    throw err;
  }
}
