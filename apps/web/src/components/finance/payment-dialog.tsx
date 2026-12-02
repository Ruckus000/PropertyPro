'use client';

import { useState, useCallback, useEffect, useRef, type RefObject } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { type PaymentFeePolicy, calculateConvenienceFee } from '@propertypro/shared';
import { Skeleton } from '@/components/ui/skeleton';
import {
  type PaymentIntentResponse,
  useCreatePaymentIntent,
  useUpdatePaymentIntentMethod,
} from '@/hooks/use-payment-intent';
import { formatDateOnly } from '@/lib/utils/format-date';

/* ─────── Types ─────── */

interface LineItem {
  id: number;
  amountCents: number;
  dueDate: string;
  status: string;
  lateFeeCents: number;
}

interface PaymentDialogProps {
  communityId: number;
  lineItem: LineItem;
  unitId?: number;
  onClose: () => void;
  onSuccess: () => void;
  /** True while Stripe is confirming; the dialog must not close then. */
  onSubmittingChange: (submitting: boolean) => void;
}

type IntentState =
  | { status: 'pending' }
  | { status: 'ready'; data: PaymentIntentResponse }
  | { status: 'error'; message: string };

/* ─────── Helpers ─────── */

/**
 * Lazy-initialize Stripe only in the browser to avoid SSR crashes.
 *
 * ⚠️ Keyed by CONNECTED ACCOUNT (F-15). Payments are direct charges now, so the
 * PaymentIntent lives on the association's own Stripe account and its client
 * secret does not resolve against the platform account — Stripe.js must be
 * loaded with `{ stripeAccount }` or the payment element silently fails to
 * mount, which the resident experiences as an empty dialog rather than an
 * error.
 *
 * A per-account cache rather than one singleton, because a PM who pays for two
 * associations in one session would otherwise get the first association's
 * Stripe instance for the second one's intent.
 */
const _stripePromises = new Map<string, ReturnType<typeof loadStripe>>();
function getStripePromise(stripeAccount: string | undefined) {
  if (typeof window === 'undefined') return null;
  const key = stripeAccount ?? '__platform__';
  let promise = _stripePromises.get(key);
  if (!promise) {
    promise = loadStripe(
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
      stripeAccount ? { stripeAccount } : undefined,
    );
    _stripePromises.set(key, promise);
  }
  return promise;
}

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

/**
 * Lets Stripe's own frames work with the focus trap of the dialog around `ref`.
 *
 * 1. Stripe opens 3D Secure and bank login in a frame it adds to <body>, outside
 *    the dialog, and the trap would pull focus back out of it. Focus moving into a
 *    frame outside the dialog is hidden from the trap (window capture runs before
 *    the trap's listeners on `document`).
 * 2. From the last control, Tab wraps to the card frame. Firefox ignores
 *    `iframe.focus()` during a keydown, so if focus did not move, try again after it.
 *
 * Clicks into those frames are the other half: see `body:has([data-payment-form])`
 * in globals.css.
 */
function useStripeFrameFocus(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const dialog = ref.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const isOutsideFrame = (node: EventTarget | null) =>
      node instanceof HTMLIFrameElement && !dialog.contains(node);
    const hideFromTrap = (event: FocusEvent) => {
      const landing = event.type === 'focusin' ? event.target : event.relatedTarget;
      if (isOutsideFrame(landing)) event.stopImmediatePropagation();
    };
    const retryWrap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.shiftKey || !event.defaultPrevented) return;
      const from = document.activeElement;
      if (!dialog.contains(from)) return;
      setTimeout(() => {
        if (document.activeElement === from) dialog.querySelector('iframe')?.focus();
      });
    };
    window.addEventListener('focusin', hideFromTrap, true);
    window.addEventListener('focusout', hideFromTrap, true);
    document.addEventListener('keydown', retryWrap);
    return () => {
      window.removeEventListener('focusin', hideFromTrap, true);
      window.removeEventListener('focusout', hideFromTrap, true);
      document.removeEventListener('keydown', retryWrap);
    };
  }, [ref]);
}

/* ─────── Main Dialog ─────── */

/** What goes inside the Make Payment dialog; payment-portal.tsx owns the dialog itself. */
export function PaymentDialog({
  communityId,
  lineItem,
  unitId,
  onClose,
  onSuccess,
  onSubmittingChange,
}: PaymentDialogProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  useStripeFrameFocus(rootRef);
  const totalCents = lineItem.amountCents + lineItem.lateFeeCents;

  const { mutateAsync: createIntent } = useCreatePaymentIntent(communityId, lineItem.id, unitId);
  const [intent, setIntent] = useState<IntentState>({ status: 'pending' });

  // The answer is kept in this component's state, not read back from the
  // mutation. Strict mode (every `next dev`) unmounts and remounts once, and a
  // mutation started before that never reports to the remounted observer: the
  // form sat on its placeholder forever, success or failure.
  const startIntent = useCallback(() => {
    setIntent({ status: 'pending' });
    createIntent().then(
      (data) => setIntent({ status: 'ready', data }),
      (err: unknown) =>
        setIntent({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to prepare payment',
        }),
    );
  }, [createIntent]);

  // One payment per opening: the ref survives strict mode's remount.
  const intentCreated = useRef(false);
  useEffect(() => {
    if (!intentCreated.current) {
      intentCreated.current = true;
      startIntent();
    }
  }, [startIntent]);

  const intentData = intent.status === 'ready' ? intent.data : null;
  const feePolicy = intentData?.feePolicy;

  return (
    <div ref={rootRef} data-payment-form>
      {/* Line Item Summary */}
      <div className="mb-4 rounded-md bg-surface-page p-4">
        <div className="flex justify-between text-sm">
          <span className="text-content-secondary">Assessment Due</span>
          <span className="text-content">{formatDateOnly(lineItem.dueDate)}</span>
        </div>
        <div className="mt-1 flex justify-between text-sm">
          <span className="text-content-secondary">Amount</span>
          <span className="text-content">{formatCents(lineItem.amountCents)}</span>
        </div>
        {lineItem.lateFeeCents > 0 && (
          <div className="mt-1 flex justify-between text-sm">
            <span className="text-status-danger">Late Fee</span>
            <span className="text-status-danger">{formatCents(lineItem.lateFeeCents)}</span>
          </div>
        )}
        <div className="mt-2 flex justify-between border-t border-edge pt-2 text-sm font-semibold">
          <span className="text-content">Subtotal</span>
          <span className="text-content">{formatCents(totalCents)}</span>
        </div>
      </div>

      {/* Fee Estimate — only shown for owner_pays before method selection */}
      {feePolicy === 'owner_pays' && (
        <div className="mb-4 rounded-md border border-edge-subtle bg-interactive-subtle p-3">
          <p className="text-xs font-medium text-interactive">Convenience Fee</p>
          <div className="mt-1 flex gap-4 text-xs text-content-link">
            <span>Card: ~{formatCents(calculateConvenienceFee(totalCents, 'card'))}</span>
            <span>ACH: ~{formatCents(calculateConvenienceFee(totalCents, 'us_bank_account'))}</span>
          </div>
          <p className="mt-1 text-xs text-content-link">
            A convenience fee applies for online payments. To avoid this fee,
            mail a check to your association.
          </p>
        </div>
      )}

      {/* Stripe Payment Element */}
      {intent.status === 'pending' && (
        <div className="space-y-3 py-4">
          <Skeleton className="h-10 w-full" />
          <div className="flex gap-3">
            <Skeleton className="h-10 w-1/2" />
            <Skeleton className="h-10 w-1/2" />
          </div>
        </div>
      )}

      {intent.status === 'error' && (
        <div className="rounded-md border border-status-danger-border bg-status-danger-bg p-4">
          <p role="alert" className="text-sm text-status-danger">
            {intent.message}
          </p>
          <button
            onClick={startIntent}
            className="mt-2 text-sm font-medium text-status-danger underline hover:text-status-danger"
          >
            Try Again
          </button>
        </div>
      )}

      {intentData && (
        <Elements
          stripe={getStripePromise(intentData.stripeAccountId)}
          options={{
            clientSecret: intentData.clientSecret,
            appearance: {
              theme: 'stripe',
              variables: {
                // Stripe Elements render inside a cross-origin iframe, so
                // CSS custom properties from the host document are not
                // resolvable there — the SDK requires a static color.
                colorPrimary: '#4f46e5', // design-tokens:exempt — Stripe Elements appearance API requires a static color; the iframe can't resolve host-page CSS vars
              },
            },
          }}
        >
          <CheckoutForm
            communityId={communityId}
            paymentIntentId={intentData.paymentIntentId}
            feePolicy={intentData.feePolicy}
            baseAmountCents={totalCents}
            onSuccess={onSuccess}
            onClose={onClose}
            onSubmittingChange={onSubmittingChange}
          />
        </Elements>
      )}
    </div>
  );
}

/* ─────── Checkout Form ─────── */

interface CheckoutFormProps {
  communityId: number;
  paymentIntentId: string;
  feePolicy: PaymentFeePolicy;
  baseAmountCents: number;
  onSuccess: () => void;
  onClose: () => void;
  onSubmittingChange: (submitting: boolean) => void;
}

function CheckoutForm({
  communityId,
  paymentIntentId,
  feePolicy,
  baseAmountCents,
  onSuccess,
  onClose,
  onSubmittingChange,
}: CheckoutFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentMethod, setCurrentMethod] = useState<'card' | 'us_bank_account'>('card');
  const [confirmedFee, setConfirmedFee] = useState<number | null>(null);
  const [totalCharge, setTotalCharge] = useState(baseAmountCents);

  // Call update-intent immediately with default method (card), and on method change
  const updateMutation = useUpdatePaymentIntentMethod(communityId, paymentIntentId, {
    onSuccess: (data) => {
      setConfirmedFee(data.convenienceFeeCents);
      setTotalCharge(data.totalChargeCents);
    },
  });

  // Set the default method (card) on every mount. Not guarded by a ref: strict
  // mode (every `next dev`) remounts once, and a call made before that never
  // reports back, which left Pay disabled. Setting the method twice is harmless.
  const { mutate: updateMethod } = updateMutation;
  useEffect(() => {
    updateMethod('card');
  }, [updateMethod]);

  const handlePaymentMethodChange = useCallback(
    (e: { value: { type: string } }) => {
      const method = e.value.type === 'us_bank_account' ? 'us_bank_account' : 'card';
      if (method !== currentMethod) {
        setCurrentMethod(method);
        updateMutation.mutate(method);
      }
    },
    [currentMethod, updateMutation],
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!stripe || !elements) return;

      // ponytail: if Stripe never settles this, only a reload closes the dialog; a timeout
      // could not tell a slow 3D Secure from a dead one. Trigger: a report of a stuck form.
      setSubmitting(true);
      onSubmittingChange(true);
      setError(null);

      let submitError: { message?: string } | undefined;
      try {
        ({ error: submitError } = await stripe.confirmPayment({
          elements,
          confirmParams: {
            // The success page reads the PI from this community's connected
            // account and checks the viewer's membership in it (Stripe appends
            // `payment_intent` to this URL).
            return_url: `${window.location.origin}/payments/success?communityId=${communityId}`,
          },
          redirect: 'if_required',
        }));
      } catch {
        // The dialog cannot be closed while submitting, so a throw must end it too. It
        // says nothing about the charge: the payment may have gone through.
        submitError = { message: "We couldn't confirm this payment. Check your payment history before trying again." };
      }

      if (submitError) {
        setError(submitError.message ?? 'Payment failed');
        setSubmitting(false);
        onSubmittingChange(false);
      } else {
        onSuccess();
      }
    },
    [stripe, elements, onSuccess, onSubmittingChange, communityId],
  );

  const displayFee = confirmedFee ?? (feePolicy === 'owner_pays'
    ? calculateConvenienceFee(baseAmountCents, currentMethod)
    : 0);

  return (
    <form onSubmit={handleSubmit}>
      <PaymentElement
        onChange={handlePaymentMethodChange}
        options={{
          layout: 'tabs',
          paymentMethodOrder: ['card', 'us_bank_account'],
          // Link is off: through it Stripe offers Klarna instalments, which the
          // intent's card + bank types do not stop, and each association's own
          // Stripe settings turn it back on. Dues are paid by card or bank
          // (owner decision, 2026-12-02).
          wallets: { link: 'never' },
        }}
      />

      {/* Confirmed fee breakdown for owner_pays */}
      {feePolicy === 'owner_pays' && displayFee > 0 && (
        <div className="mt-3 rounded-md bg-surface-page p-3">
          <div className="flex justify-between text-sm">
            <span className="text-content-secondary">Convenience Fee</span>
            <span className="text-content">{formatCents(displayFee)}</span>
          </div>
          <div className="mt-1 flex justify-between text-sm font-semibold">
            <span className="text-content">Total</span>
            <span className="text-content">{formatCents(totalCharge)}</span>
          </div>
        </div>
      )}

      {submitting && (
        <p role="status" className="mt-3 text-sm text-content-secondary">
          Processing your payment. Please keep this window open.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-status-danger">{error}</p>
      )}

      {updateMutation.isError && (
        <p className="mt-3 text-sm text-status-danger">
          Failed to calculate fees.{' '}
          <button
            type="button"
            onClick={() => updateMutation.mutate(currentMethod)}
            className="font-medium underline hover:text-status-danger"
          >
            Retry
          </button>
        </p>
      )}

      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="flex-1 rounded-md border border-edge-strong bg-surface-card px-4 py-2.5 text-sm font-medium text-content-secondary hover:bg-surface-hover disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!stripe || submitting || updateMutation.isPending || updateMutation.isError}
          className="flex-1 rounded-md bg-interactive px-4 py-2.5 text-sm font-medium text-content-inverse hover:bg-interactive-hover disabled:opacity-50"
        >
          {submitting
            ? 'Processing...'
            : `Pay ${formatCents(totalCharge)}`}
        </button>
      </div>
    </form>
  );
}
