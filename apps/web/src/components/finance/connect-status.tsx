'use client';

import { useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
  SectionRow,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AlertBanner } from '@propertypro/ui/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { failureMessage } from '@/lib/api/failure-message';
import {
  useStripeConnectStatus,
  useStartStripeOnboarding,
  stripeConnectStatusKey,
  type ConnectStatusData,
} from '@/hooks/use-stripe-connect';

type ConnectState = 'connected' | 'incomplete' | 'reviewing' | 'not-connected';

/**
 * The four states of the Stripe connection: the mark, the word, the sentence and
 * the one action. `action` is the section's filled primary; a connected account
 * has none.
 */
const CONNECT_STATUS: Record<
  ConnectState,
  { glyph: StatusGlyphKind; word: string; action: { label: string; pending: string } | null }
> = {
  connected: { glyph: 'done', word: 'Connected', action: null },
  incomplete: {
    glyph: 'attention',
    word: 'Setup incomplete',
    action: { label: 'Resume Setup', pending: 'Redirecting...' },
  },
  // Details submitted, but Stripe has not enabled charges yet. Stripe does this
  // while it verifies the account, and it can also ask for more information.
  reviewing: {
    glyph: 'in-progress',
    word: 'In review',
    action: { label: 'Open Stripe Setup', pending: 'Redirecting...' },
  },
  'not-connected': {
    glyph: 'not-started',
    word: 'Not connected',
    action: { label: 'Connect with Stripe', pending: 'Redirecting to Stripe...' },
  },
};

function connectState(data: ConnectStatusData): ConnectState {
  if (data.connected && data.onboardingComplete && data.chargesEnabled) return 'connected';
  if (data.connected && !data.onboardingComplete) return 'incomplete';
  if (data.connected) return 'reviewing';
  return 'not-connected';
}

function sentenceFor(state: ConnectState, data: ConnectStatusData): string {
  switch (state) {
    case 'connected':
      return `Account ${data.stripeAccountId} is active. Payments and payouts are enabled.`;
    case 'incomplete':
      return 'Your Stripe account is linked but onboarding is not yet complete.';
    case 'reviewing':
      return (
        'Stripe is reviewing your account. Your details are submitted. Payments turn on once Stripe finishes verifying '
        + 'the account. If Stripe asks for more information, open your Stripe setup to provide it.'
      );
    case 'not-connected':
      return (
        'Set up Stripe to collect assessment payments from unit owners. '
        + "You'll be redirected to Stripe to complete account verification."
      );
  }
}

export function ConnectStatus({ communityId }: { communityId: number }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const status = useStripeConnectStatus(communityId);
  const { data, isPending, isError } = status;

  const onboardMutation = useStartStripeOnboarding(communityId);

  const handleConnect = useCallback(() => {
    setError(null);
    onboardMutation.mutate(undefined, {
      onSuccess: (result) => {
        if (result.onboardingUrl) {
          window.location.href = result.onboardingUrl;
        } else {
          queryClient.invalidateQueries({
            queryKey: stripeConnectStatusKey(communityId),
          });
        }
      },
      onError: (err) => {
        setError(failureMessage(err, 'Failed to start onboarding'));
      },
    });
  }, [onboardMutation, queryClient, communityId]);

  if (isPending) {
    return (
      <Section aria-busy="true" aria-labelledby="connect-status">
        <SectionHeader id="connect-status" title="Stripe connection" />
        <div className="space-y-2 px-4 pb-4">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </Section>
    );
  }

  // Read the failure first: without the status, "Not connected" would be a guess.
  if (isError && !data) {
    return (
      <Section aria-labelledby="connect-status">
        <SectionHeader id="connect-status" title="Stripe connection" />
        <SectionError
          message="We couldn’t load the payment connection status. Please try again."
          onRetry={() => void status.refetch()}
        />
      </Section>
    );
  }

  if (!data) return null;

  const state = connectState(data);
  const { glyph, word, action } = CONNECT_STATUS[state];
  const showSteps = state === 'connected' || state === 'reviewing';

  return (
    <Section aria-labelledby="connect-status">
      <SectionHeader id="connect-status" title="Stripe connection" />
      {isError && (
        <div className="px-4 pb-3">
          <AlertBanner
            status="danger"
            variant="subtle"
            title="We couldn’t refresh the connection status. What you see may be out of date."
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => void status.refetch()}>
                Try again
              </Button>
            }
          />
        </div>
      )}
      {/* One block, so the last row drops its rule and the footer's is the only line. */}
      <div>
        <SectionRow
          label={<StatusGlyph kind={glyph} label={word} />}
          description={sentenceFor(state, data)}
        />
        {showSteps && (
          <>
            <SectionRow label="Onboarding" control={<StepWord ok={data.onboardingComplete} />} />
            <SectionRow label="Charges" control={<StepWord ok={data.chargesEnabled} />} />
            <SectionRow label="Payouts" control={<StepWord ok={data.payoutsEnabled} />} />
          </>
        )}
      </div>
      {error && (
        <div className="px-4 pb-3">
          <AlertBanner status="danger" variant="subtle" title={error} />
        </div>
      )}
      {action && (
        <SectionFooter>
          <Button type="button" size="sm" onClick={handleConnect} disabled={onboardMutation.isPending}>
            {onboardMutation.isPending ? action.pending : action.label}
          </Button>
        </SectionFooter>
      )}
    </Section>
  );
}

function StepWord({ ok }: { ok: boolean }) {
  return (
    <StatusGlyph kind={ok ? 'done' : 'attention'} label={ok ? 'Active' : 'Pending'} />
  );
}
