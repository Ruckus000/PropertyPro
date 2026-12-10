'use client';

import { useEffect, useState, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { useCompleteStripeConnect } from '@/hooks/use-stripe-connect-complete';

type Status = 'exchanging' | 'success' | 'reviewing' | 'incomplete' | 'error';

// Outcome words match the payments page's CONNECT_STATUS (connect-status.tsx).
const OUTCOMES: Record<
  'success' | 'reviewing' | 'incomplete',
  { title: string; word: string; glyph: StatusGlyphKind; body: string }
> = {
  success: {
    title: 'Stripe connected',
    word: 'Connected',
    glyph: 'done',
    body: 'Your account has been linked. Redirecting to Payments\u2026',
  },
  reviewing: {
    title: 'Stripe is reviewing your account',
    word: 'In review',
    glyph: 'in-progress',
    body: 'Your details are submitted. Payments turn on once Stripe finishes verifying the account. Redirecting\u2026',
  },
  incomplete: {
    title: "Stripe setup isn't finished",
    word: 'Setup incomplete',
    glyph: 'attention',
    body: "Your account is saved. Choose Resume Setup on the payments page whenever you're ready to finish. Redirecting\u2026",
  },
};

/**
 * Return page for Stripe's hosted Connect onboarding.
 *
 * Stripe sends the admin here with only `?communityId=` when they finish OR
 * leave onboarding, so arriving here proves nothing. The page asks the backend
 * to re-read the saved account from Stripe, says whether setup is finished,
 * then returns to the payments settings page.
 */
export default function StripeConnectCallbackPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<Status>('exchanging');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const exchanged = useRef(false);
  // Depend on the stable `mutateAsync` (referentially stable in TanStack
  // Query) rather than the whole mutation result object (which is NOT
  // stable across renders) — lets the effect satisfy exhaustive-deps
  // without an eslint suppression.
  const { mutateAsync: completeStripeConnect } = useCompleteStripeConnect();

  const communityId = Number(searchParams.get('communityId'));
  const validId = Number.isInteger(communityId) && communityId > 0;

  useEffect(() => {
    if (exchanged.current) return;
    exchanged.current = true;

    if (!validId) {
      setStatus('error');
      setErrorMsg('This link is missing its community. Please start again from Payments.');
      return;
    }

    completeStripeConnect({ communityId })
      .then((result) => {
        setStatus(
          !result.onboardingComplete
            ? 'incomplete'
            : result.chargesEnabled
              ? 'success'
              : 'reviewing',
        );
        // Redirect to payments settings after a short delay
        setTimeout(() => {
          router.push(`/settings/payments?communityId=${communityId}`);
        }, 2000);
      })
      .catch((err) => {
        setStatus('error');
        // A dropped connection rejects with the browser's own TypeError ("Failed to fetch"),
        // a non-JSON reply with a SyntaxError: neither is words for a person.
        setErrorMsg(
          err instanceof Error && !(err instanceof TypeError) && !(err instanceof SyntaxError)
            ? err.message
            : 'Something went wrong',
        );
      });
  }, [communityId, validId, router, completeStripeConnect]);

  const paymentsHref = validId
    ? `/settings/payments?communityId=${communityId}`
    : '/settings/payments';
  const outcome = status === 'exchanging' || status === 'error' ? null : OUTCOMES[status];
  const title =
    status === 'exchanging'
      ? 'Checking your Stripe account…'
      : status === 'error'
        ? 'Connection failed'
        : outcome!.title;

  // Help stays on in every state, as on the other focus pages.
  return (
    <PageLayout template="focus" header={<PageHeader title={title} />}>
      {/* One polite live region, mounted from first paint, so each outcome (and the
          failure) is announced before the 2s redirect. */}
      <div
        role="status"
        aria-live="polite"
        aria-busy={status === 'exchanging'}
        className="flex flex-col items-start gap-2"
      >
        {status === 'exchanging' && (
          <div className="flex items-center gap-3">
            <Loader2 aria-hidden className="size-5 animate-spin text-content-tertiary" />
            <p className="text-sm text-content-secondary">
              Please wait while we finalize your account setup.
            </p>
          </div>
        )}
        {outcome && (
          <>
            <StatusGlyph kind={outcome.glyph} label={outcome.word} />
            <p className="text-sm text-content-secondary">{outcome.body}</p>
          </>
        )}
        {status === 'error' && <p className="text-sm text-status-danger">{errorMsg}</p>}
      </div>
      {status === 'error' && (
        <Button variant="outline" className="mt-4" asChild>
          <Link href={paymentsHref}>Back to payments</Link>
        </Button>
      )}
    </PageLayout>
  );
}
