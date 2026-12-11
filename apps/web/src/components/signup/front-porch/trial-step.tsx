'use client';

/**
 * Free-trial step: pick a plan, then Stripe Embedded Checkout mounts inline.
 *
 * Decision (2026-10-06): Embedded Checkout inside the step rather than custom
 * card fields. Stripe renders its own iframe — so the card area looks like
 * Stripe's, not the drawn card row — and we keep Stripe owning SCA/3DS, the
 * trial subscription, and the return redirect to `/signup/checkout/return`.
 *
 * "Start free trial" is where the answers become a `pending_signups` row
 * (`POST /api/v1/auth/signup/details`) and where Terms acceptance is recorded,
 * which is why the agreement line sits next to that button. Changing the plan
 * afterwards re-submits: the server closes the open Checkout session first
 * (`closeCheckoutSession`), so the old price can no longer be paid.
 */
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from '@stripe/react-stripe-js';
import { Check, Lock } from 'lucide-react';
import { PlanBadge } from '@propertypro/ui';
import { SIGNUP_TRIAL_DAYS, type CommunityType } from '@propertypro/shared';
import { AlertBanner } from '@/components/shared/alert-banner';
import { submitSignupDetails, type SignupDetailsBody } from '@/hooks/use-email-first-signup';
import { createCheckoutSession } from '@/lib/actions/checkout';
import { ApiRequestError } from '@/lib/api/request-json';
import type { SignupPlanId, SignupPlanOption } from '@/lib/auth/signup-schema';
import { getStripePromise } from '@/lib/stripe/browser';
import { StepFooter, choiceCardClass } from './step-parts';

export type SignupDetailsPayload = Omit<SignupDetailsBody, 'planKey' | 'termsAccepted'>;

interface TrialStepProps {
  communityType: CommunityType;
  plans: readonly SignupPlanOption[];
  selectedPlan: SignupPlanId;
  onSelectPlan: (id: SignupPlanId) => void;
  trialEnd: { long: string; short: string };
  details: SignupDetailsPayload;
  onBack: () => void;
  /** The row the answers became; the "you" step excludes it from availability checks. */
  onSaved: (signupRequestId: string) => void;
  /** A field the server refused. Returns true when the user was sent to fix it. */
  onRejected: (field: string, message: string) => boolean;
}

type CheckoutState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; clientSecret: string }
  | { kind: 'error'; message: string; signedOut?: boolean };

export function TrialStep({
  plans,
  selectedPlan,
  onSelectPlan,
  trialEnd,
  details,
  onBack,
  onSaved,
  onRejected,
}: TrialStepProps) {
  const [checkout, setCheckout] = useState<CheckoutState>({ kind: 'idle' });
  const started = useRef(false);
  const plan = plans.find((p) => p.id === selectedPlan) ?? plans[0]!;

  async function start(planKey: SignupPlanId) {
    setCheckout({ kind: 'loading' });
    let signupRequestId: string;
    try {
      ({ signupRequestId } = await submitSignupDetails({ ...details, planKey, termsAccepted: true }));
    } catch (err) {
      if (!(err instanceof ApiRequestError)) {
        setCheckout({ kind: 'error', message: "We couldn't reach PropertyPro. Check your connection and try again." });
        return;
      }
      if (err.status === 401 || err.status === 403) {
        setCheckout({
          kind: 'error',
          message: 'Your sign-in expired. Your answers are saved on this device — sign in again to finish.',
          signedOut: true,
        });
        return;
      }
      const fieldErrors = err.details?.['fieldErrors'] as Record<string, string[] | undefined> | undefined;
      const field =
        (typeof err.details?.['field'] === 'string' ? (err.details['field'] as string) : undefined)
        ?? Object.keys(fieldErrors ?? {})[0];
      const message = (field && fieldErrors?.[field]?.[0]) || err.message;
      if (field && onRejected(field, message)) return;
      setCheckout({ kind: 'error', message: err.message });
      return;
    }

    onSaved(signupRequestId);
    const session = await createCheckoutSession(signupRequestId).catch(() => null);
    if (session && !session.ok && session.field && onRejected(session.field, session.error)) return;
    if (!session || !session.ok) {
      setCheckout({ kind: 'error', message: session && !session.ok ? session.error : 'Unable to start checkout. Please try again.' });
      return;
    }
    setCheckout({ kind: 'ready', clientSecret: session.clientSecret });
  }

  // After the first start, a plan change re-prices the open checkout.
  useEffect(() => {
    if (started.current) void start(selectedPlan);
    // `start` closes over the latest details; only the plan should trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlan]);

  const stripe = getStripePromise();

  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm font-medium text-content-secondary">{`Free for ${SIGNUP_TRIAL_DAYS} days`}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {plans.map((p) => {
          const selected = p.id === plan.id;
          return (
            <button
              key={p.id}
              id={`fp-plan-${p.id}`}
              type="button"
              aria-pressed={selected}
              disabled={checkout.kind === 'loading'}
              onClick={() => {
                if (p.id === plan.id) return;
                onSelectPlan(p.id);
              }}
              className={choiceCardClass(selected)}
            >
              <span className="flex items-center gap-2">
                <span className="text-lg font-semibold">{p.label}</span>
                {p.id === 'professional' ? <PlanBadge variant="pro" /> : null}
              </span>
              <span>
                <span className="text-2xl font-semibold">${p.monthlyPriceUsd}</span>
                <span className="text-sm text-content-secondary"> /month after trial</span>
              </span>
              <span className="text-sm text-content-secondary">{p.description}</span>
              {selected ? <Check className="absolute right-3 top-3 size-4 text-content" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 border-y border-edge py-3">
        <div className="flex justify-between text-base">
          <span>Due today</span>
          <strong className="font-semibold">$0.00</strong>
        </div>
        <div className="flex justify-between text-sm tabular-nums text-content-secondary">
          <span>Starting {trialEnd.long}</span>
          <span>${plan.monthlyPriceUsd}.00/month</span>
        </div>
      </div>

      {checkout.kind === 'error' ? (
        <AlertBanner
          status="danger"
          variant="subtle"
          title="Checkout didn't start"
          description={checkout.message}
          actionPlacement="below"
          action={
            checkout.signedOut ? (
              <Link href="/signup" className="text-sm font-medium text-content-link hover:underline">
                Get a new sign-in link
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {checkout.kind === 'ready' && stripe ? (
        <div data-testid="embedded-checkout">
          {/* key: a new client secret is a new session; the provider cannot swap it. */}
          <EmbeddedCheckoutProvider key={checkout.clientSecret} stripe={stripe} options={{ clientSecret: checkout.clientSecret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
          <div className="mt-2 flex items-center gap-2 text-xs text-content-tertiary">
            <Lock className="size-3" aria-hidden="true" />
            Processed securely by Stripe. PropertyPro never sees your full card number.
          </div>
        </div>
      ) : null}

      {checkout.kind === 'ready' && !stripe ? (
        <AlertBanner
          status="danger"
          variant="subtle"
          title="Payment is unavailable"
          description="Payment system is temporarily unavailable. Please try again shortly."
        />
      ) : null}

      {checkout.kind !== 'ready' ? (
        <>
          <p className="m-0 text-sm text-content-tertiary">
            By starting your trial, you agree to the{' '}
            <Link href="/legal/terms" target="_blank" rel="noreferrer" className="text-content-link hover:underline">Terms of Service</Link>{' '}
            and{' '}
            <Link href="/legal/privacy" target="_blank" rel="noreferrer" className="text-content-link hover:underline">Privacy Policy</Link>.
          </p>
          <StepFooter
            note={`Cancel anytime before ${trialEnd.short}.`}
            cta="Start free trial"
            busy={checkout.kind === 'loading'}
            onBack={onBack}
            onNext={() => {
              started.current = true;
              void start(plan.id);
            }}
          />
        </>
      ) : (
        <StepFooter onBack={onBack} cta={null} />
      )}
    </div>
  );
}
