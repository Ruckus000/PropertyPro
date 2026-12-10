'use client';

/**
 * Claim-root page (role-v3 Phase 2b), on the focus template. Two sections, both
 * driven by `useMyRootless`:
 *
 * 1. **Dispute this claim** — only when `?dispute=<communityId>` is present (the
 *    `RootClaimedEmail` link target); a destructive confirm wired to
 *    `useDisputeRootClaim`. Drawn first. This closes the dispute loop.
 *
 * 2. **Communities without a root manager** — every community where the caller
 *    is a rootless property_manager, each with a "Claim" button, plus "Claim all"
 *    in the footer. A row's result replaces its button.
 *
 * All `/api/v1` access goes through the hooks (never raw fetch in the
 * component) — `guard:component-api-calls`.
 */
import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { failureMessage } from '@/lib/api/failure-message';
import {
  useMyRootless,
  useClaimRoot,
  useDisputeRootClaim,
  type ClaimResult,
  type DisputeResult,
} from '@/hooks/use-claim-root';

function claimOutcome(result: ClaimResult): { kind: StatusGlyphKind; label: string } {
  if (result.claimed) return { kind: 'done', label: 'Claimed' };
  if (result.reason === 'already_claimed') return { kind: 'attention', label: 'Already claimed' };
  return { kind: 'overdue', label: 'Couldn’t claim' };
}

function disputeOutcome(result: DisputeResult): { kind: StatusGlyphKind; label: string; text: string } {
  if (!result.disputed) {
    return {
      kind: 'not-started',
      label: 'Nothing to dispute',
      text: 'No current root manager — there is nothing to dispute.',
    };
  }
  if (result.alreadyOpen) {
    return {
      kind: 'attention',
      label: 'Dispute already open',
      text: 'A dispute is already open for this community.',
    };
  }
  return {
    kind: 'done',
    label: 'Dispute opened',
    text: 'We’ve sent it to the platform team for review.',
  };
}

const ROW =
  'flex items-center justify-between gap-3 border-b border-edge px-4 py-3 last:border-b-0';

export function ClaimRootClient() {
  const searchParams = useSearchParams();
  const idPrefix = useId();
  const disputeParam = searchParams.get('dispute');
  const disputeCommunityId = disputeParam ? Number(disputeParam) : null;
  const hasDispute =
    disputeCommunityId != null && Number.isInteger(disputeCommunityId) && disputeCommunityId > 0;

  const { data: rootless, isLoading, isError, error, refetch } = useMyRootless();
  const claimRoot = useClaimRoot();
  const disputeClaim = useDisputeRootClaim();

  // Per-community claim results keyed by communityId (single + claim-all).
  const [results, setResults] = useState<Record<number, ClaimResult>>({});
  const [claimError, setClaimError] = useState<string | null>(null);

  const disputeCommunityName = useMemo(() => {
    if (!hasDispute) return null;
    return rootless?.find((c) => c.id === disputeCommunityId)?.name ?? null;
  }, [hasDispute, rootless, disputeCommunityId]);

  async function runClaim(input: Parameters<typeof claimRoot.mutateAsync>[0]) {
    setClaimError(null);
    try {
      const out = await claimRoot.mutateAsync(input);
      setResults((prev) => {
        const merged = { ...prev };
        for (const r of out) merged[r.communityId] = r;
        return merged;
      });
    } catch (err) {
      setClaimError(failureMessage(err, 'We couldn’t claim right now. Please try again.'));
    }
  }

  const unclaimedLeft = (rootless ?? []).some((c) => !results[c.id]);

  return (
    <PageLayout
      template="focus"
      header={
        <PageHeader
          title="Claim root manager"
          description="Take ownership of role management for communities that don’t have a root manager yet."
        />
      }
    >
      {hasDispute && (
        <Section>
          <div data-testid="dispute-card">
            <SectionHeader title="Dispute this claim" />
            <div className="space-y-3 px-4 py-3">
              <p className="text-sm text-content-secondary">
                {disputeCommunityName
                  ? `Someone claimed the root manager role for ${disputeCommunityName}.`
                  : 'Someone claimed the root manager role for this community.'}{' '}
                If you believe this was a mistake, open a dispute and a platform admin will review it.
              </p>
              {disputeClaim.isError && !disputeClaim.data && (
                <AlertBanner
                  status="danger"
                  variant="subtle"
                  title={failureMessage(
                    disputeClaim.error,
                    'We couldn’t open the dispute. Please try again.',
                  )}
                />
              )}
              {disputeClaim.data && (
                <div role="status" className="space-y-1">
                  <StatusGlyph
                    kind={disputeOutcome(disputeClaim.data).kind}
                    label={disputeOutcome(disputeClaim.data).label}
                  />
                  <p className="text-sm text-content-secondary">
                    {disputeOutcome(disputeClaim.data).text}
                  </p>
                </div>
              )}
            </div>
            {!disputeClaim.data && (
              <SectionFooter>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => disputeClaim.mutate({ communityId: disputeCommunityId! })}
                  loading={disputeClaim.isPending}
                  data-testid="dispute-confirm"
                >
                  Dispute this claim
                </Button>
              </SectionFooter>
            )}
          </div>
        </Section>
      )}

      <Section>
        <SectionHeader title="Communities without a root manager" />
        {isLoading ? (
          <div className="space-y-3 px-4 py-3" data-testid="claim-root-loading">
            <Skeleton className="h-10 w-full rounded-md" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
        ) : isError ? (
          <SectionError
            message={failureMessage(error, 'We couldn’t load your communities.')}
            onRetry={() => refetch()}
          />
        ) : !rootless || rootless.length === 0 ? (
          <p className="px-4 py-3 text-sm text-content-secondary">
            None of your communities is missing a root manager.
          </p>
        ) : (
          <>
            {claimError && (
              <div className="px-4 pt-3">
                <AlertBanner status="danger" variant="subtle" title={claimError} />
              </div>
            )}
            <ul>
              {rootless.map((community) => {
                const result = results[community.id];
                const outcome = result ? claimOutcome(result) : null;
                const nameId = `${idPrefix}-name-${community.id}`;
                return (
                  <li key={community.id} data-testid={`rootless-community-${community.id}`} className={ROW}>
                    <div className="min-w-0">
                      <p id={nameId} className="text-base font-medium text-content">
                        {community.name}
                      </p>
                      <p className="text-sm text-content-secondary">{community.slug}</p>
                    </div>
                    {outcome ? (
                      <StatusGlyph kind={outcome.kind} label={outcome.label} />
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        aria-describedby={nameId}
                        onClick={() => runClaim({ communityId: community.id })}
                        disabled={claimRoot.isPending}
                        data-testid={`claim-${community.id}`}
                      >
                        Claim
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {unclaimedLeft && (
              <SectionFooter note="Claiming makes you the root manager. Other managers of the community will be notified.">
                <Button
                  type="button"
                  onClick={() => runClaim({ claimAll: true })}
                  loading={claimRoot.isPending}
                  data-testid="claim-all"
                >
                  Claim all
                </Button>
              </SectionFooter>
            )}
          </>
        )}
      </Section>
    </PageLayout>
  );
}
