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
import { useEffect, useMemo, useRef, useState } from 'react';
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
  type RootlessCommunity,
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

/** What a screen reader hears when a claim lands. */
function claimAnnouncement(name: string, result: ClaimResult): string {
  return `${name}: ${claimOutcome(result).label}`;
}

function claimAllAnnouncement(results: ClaimResult[]): string {
  const claimed = results.filter((r) => r.claimed).length;
  const already = results.filter((r) => !r.claimed && r.reason === 'already_claimed').length;
  const failed = results.length - claimed - already;
  const parts = [
    claimed > 0 ? `${claimed} claimed` : null,
    already > 0 ? `${already} already claimed` : null,
    failed > 0 ? `${failed} couldn’t be claimed` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Nothing to claim';
}

/** A row's result keeps the row on screen even after the refetched list drops it. */
interface ClaimedRow {
  community: RootlessCommunity;
  result: ClaimResult;
  /** Where the row sat when it was claimed, so it keeps its place. */
  index: number;
}

type FocusRequest = { n: number; target: number | 'all' };

const ROW =
  'flex items-center justify-between gap-3 border-b border-edge px-4 py-3 last:border-b-0';

export function ClaimRootClient() {
  const searchParams = useSearchParams();
  const disputeParam = searchParams.get('dispute');
  const disputeCommunityId = disputeParam ? Number(disputeParam) : null;
  const hasDispute =
    disputeCommunityId != null && Number.isInteger(disputeCommunityId) && disputeCommunityId > 0;

  const { data: rootless, isLoading, isError, error, refetch } = useMyRootless();
  const claimRoot = useClaimRoot();
  const disputeClaim = useDisputeRootClaim();

  // Per-community claim results keyed by communityId (single + claim-all). The community
  // is kept beside its result: the claim refetches the list before `mutateAsync` resolves,
  // so the claimed community is already gone from `rootless` by the time we record it.
  const [results, setResults] = useState<Record<number, ClaimedRow>>({});
  const [claimError, setClaimError] = useState<string | null>(null);
  const [pendingTarget, setPendingTarget] = useState<number | 'all' | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const communitiesRef = useRef<HTMLDivElement>(null);
  const disputeStatusRef = useRef<HTMLDivElement>(null);

  const disputeCommunityName = useMemo(() => {
    if (!hasDispute) return null;
    return rootless?.find((c) => c.id === disputeCommunityId)?.name ?? null;
  }, [hasDispute, rootless, disputeCommunityId]);

  // The rows on screen: the live list plus any resulted row it no longer holds, put back
  // where it sat.
  const rows = useMemo(() => {
    const live = rootless ?? [];
    const liveIds = new Set(live.map((c) => c.id));
    const merged = [...live];
    Object.values(results)
      .filter((r) => !liveIds.has(r.community.id))
      .sort((x, y) => x.index - y.index)
      .forEach((r) => merged.splice(Math.min(r.index, merged.length), 0, r.community));
    return merged;
  }, [rootless, results]);

  async function runClaim(
    input: Parameters<typeof claimRoot.mutateAsync>[0],
    target: number | 'all',
  ) {
    setClaimError(null);
    setPendingTarget(target);
    const known = new Map(rows.map((c, index) => [c.id, { community: c, index }]));
    try {
      const out = await claimRoot.mutateAsync(input);
      setResults((prev) => {
        const merged = { ...prev };
        for (const r of out) {
          const at = known.get(r.communityId);
          if (at) merged[r.communityId] = { community: at.community, result: r, index: at.index };
        }
        return merged;
      });
      if (target === 'all') {
        setAnnouncement(claimAllAnnouncement(out));
      } else {
        const r = out.find((x) => x.communityId === target);
        const name = known.get(target)?.community.name ?? 'Community';
        if (r) setAnnouncement(claimAnnouncement(name, r));
      }
    } catch (err) {
      setClaimError(failureMessage(err, 'We couldn’t claim right now. Please try again.'));
    } finally {
      setPendingTarget(null);
      setFocusRequest((prev) => ({ n: (prev?.n ?? 0) + 1, target }));
    }
  }

  // A button that was disabled while pending loses focus, and a replaced one is gone:
  // put focus on the next thing to act on.
  useEffect(() => {
    if (!focusRequest) return;
    const root = communitiesRef.current;
    if (!root) return;
    const button = (id: number | 'all') =>
      root.querySelector<HTMLElement>(`[data-testid="${id === 'all' ? 'claim-all' : `claim-${id}`}"]`);
    let el: HTMLElement | null = null;
    if (focusRequest.target === 'all') {
      el = button('all');
    } else {
      el = button(focusRequest.target);
      if (!el) {
        const at = rows.findIndex((c) => c.id === focusRequest.target);
        for (const c of rows.slice(at + 1)) {
          el = button(c.id);
          if (el) break;
        }
      }
    }
    if (!el) {
      el = root.querySelector<HTMLElement>('h2');
      if (el) el.tabIndex = -1;
    }
    el?.focus();
    // Only a new request moves focus, never a re-render of the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // After a dispute lands, move focus to its outcome.
  useEffect(() => {
    if (disputeClaim.data) disputeStatusRef.current?.focus();
  }, [disputeClaim.data]);

  const unclaimedLeft = rows.some((c) => {
    const r = results[c.id]?.result;
    return !r || (!r.claimed && r.reason !== 'already_claimed');
  });
  const busy = pendingTarget !== null;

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
              <div
                role="status"
                ref={disputeStatusRef}
                tabIndex={-1}
                className="space-y-1 outline-none empty:hidden"
              >
                {disputeClaim.data && (
                  <>
                    <StatusGlyph
                      kind={disputeOutcome(disputeClaim.data).kind}
                      label={disputeOutcome(disputeClaim.data).label}
                    />
                    <p className="text-sm text-content-secondary">
                      {disputeOutcome(disputeClaim.data).text}
                    </p>
                  </>
                )}
              </div>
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
        <div ref={communitiesRef}>
        <SectionHeader title="Communities without a root manager" />
        <div role="status" className="sr-only">
          {announcement}
        </div>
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
        ) : rows.length === 0 ? (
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
              {rows.map((community) => {
                const result = results[community.id]?.result;
                const outcome = result ? claimOutcome(result) : null;
                return (
                  <li key={community.id} data-testid={`rootless-community-${community.id}`} className={ROW}>
                    <div className="min-w-0">
                      <p className="text-base font-medium text-content">
                        {community.name}
                      </p>
                      <p className="text-sm text-content-secondary">{community.slug}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {outcome && <StatusGlyph kind={outcome.kind} label={outcome.label} />}
                      {(!result || (!result.claimed && result.reason !== 'already_claimed')) && (
                        <Button
                          type="button"
                          variant="outline"
                          aria-label={`Claim ${community.name}`}
                          onClick={() => runClaim({ communityId: community.id }, community.id)}
                          loading={pendingTarget === community.id}
                          disabled={busy}
                          data-testid={`claim-${community.id}`}
                        >
                          Claim
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {unclaimedLeft && (
              <SectionFooter note="Claiming makes you the root manager. Other managers of the community will be notified.">
                <Button
                  type="button"
                  onClick={() => runClaim({ claimAll: true }, 'all')}
                  loading={pendingTarget === 'all'}
                  disabled={busy}
                  data-testid="claim-all"
                >
                  Claim all
                </Button>
              </SectionFooter>
            )}
          </>
        )}
        </div>
      </Section>
    </PageLayout>
  );
}
