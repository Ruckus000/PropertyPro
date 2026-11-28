'use client';

/**
 * Board > Elections on the page kit: the Community Board frame (title, tabs)
 * and one card per election. A card expands to the viewer's ballot receipt,
 * "View Details" (the dialog stays a dialog) and, for a draft the viewer may
 * run, "Snapshot Eligibility".
 */
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Section, SectionError, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { BoardFrame } from '@/components/board/board-chrome';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatInCommunityTimezone } from '@/lib/utils/format-date';
import { getEmptyStateConfig } from '@/lib/constants/empty-states';
import {
  useBoardElectionReceipt,
  useBoardElections,
  useSnapshotEligibility,
} from '@/hooks/use-board';

// The board shows no community time zone, so times read in the viewer's own (no seconds).
const VIEWER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const ELECTIONS_EMPTY = getEmptyStateConfig('no_board_elections');

// Only an opened election needs it, so it loads on demand (perf-check budget).
const ElectionDetailDialog = dynamic(() =>
  import('@/components/board/elections/election-detail-dialog').then((m) => m.ElectionDetailDialog),
);

const ELECTION_STATUS: Record<string, { kind: StatusGlyphKind; word: string }> = {
  draft: { kind: 'not-started', word: 'Draft' },
  open: { kind: 'in-progress', word: 'Open' },
  closed: { kind: 'done', word: 'Closed' },
  certified: { kind: 'done', word: 'Certified' },
  canceled: { kind: 'not-started', word: 'Canceled' },
};

function electionStatus(status: string): { kind: StatusGlyphKind; word: string } {
  return (
    ELECTION_STATUS[status] ?? {
      kind: 'not-started',
      word: status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' '),
    }
  );
}

function ElectionReceiptSummary({
  communityId,
  electionId,
}: {
  communityId: number;
  electionId: number;
}) {
  const { data, isLoading, error } = useBoardElectionReceipt(communityId, electionId);

  if (isLoading) {
    return <p className="text-xs text-content-tertiary">Checking your receipt…</p>;
  }

  if (error || !data) {
    return (
      <p className="text-xs text-content-tertiary">
        Your voting receipt is temporarily unavailable.
      </p>
    );
  }

  if (!data.hasVoted) {
    return (
      <p className="text-xs text-content-tertiary">
        No ballot receipt is on file for your unit yet.
      </p>
    );
  }

  return (
    <div className="space-y-1 text-xs text-content-tertiary">
      <p>
        Ballot received {data.submittedAt ? formatInCommunityTimezone(data.submittedAt, VIEWER_ZONE) : 'recently'}.
      </p>
      <p>
        Receipt: <span className="font-medium text-content">{data.submissionFingerprint}</span>
      </p>
    </div>
  );
}

function EligibilitySnapshotButton({
  communityId,
  electionId,
}: {
  communityId: number;
  electionId: number;
}) {
  const snapshotEligibility = useSnapshotEligibility(communityId, electionId);

  return (
    <Button
      type="button"
      variant="outline"
      disabled={snapshotEligibility.isPending}
      onClick={(event) => {
        event.stopPropagation();
        void snapshotEligibility.mutateAsync();
      }}
    >
      Snapshot Eligibility
    </Button>
  );
}

interface BoardElectionsPanelProps {
  communityId: number;
  /** Manager: may also revoke other members' proxies. */
  isAdmin: boolean;
  /** Manager or board seat: runs elections (canActAsBoard). */
  canAdminister: boolean;
  userId: string;
}

export function BoardElectionsPanel({
  communityId,
  isAdmin,
  canAdminister,
  userId,
}: BoardElectionsPanelProps) {
  const query = useBoardElections(communityId, { limit: 25 });
  const [selectedElectionId, setSelectedElectionId] = useState<number | null>(null);
  // Mounted on first open and kept, so the dialog can animate closed.
  const [detailMounted, setDetailMounted] = useState(false);
  const elections = query.data ?? [];

  return (
    <>
      <BoardFrame records="cards" description="Statutory elections for your association, and your ballot receipts.">
        {query.isPending ? (
          <Section bare>
            <div className="space-y-3" role="status" aria-label="Loading elections">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          </Section>
        ) : query.isError ? (
          <Section>
            <SectionError
              message={`We couldn't load elections. ${
                query.error instanceof Error ? query.error.message : 'Please try again.'
              }`}
              onRetry={() => void query.refetch()}
            />
          </Section>
        ) : elections.length === 0 ? (
          <Section>
            <SectionFirstRun
              headingLevel={2}
              title={ELECTIONS_EMPTY.title}
              description={ELECTIONS_EMPTY.description}
            />
          </Section>
        ) : (
          <Section bare className="space-y-4">
            {elections.map((election) => (
              <ElectionCard
                key={election.id}
                communityId={communityId}
                election={election}
                canAdminister={canAdminister}
                onOpen={() => {
                  setDetailMounted(true);
                  setSelectedElectionId(election.id);
                }}
              />
            ))}
          </Section>
        )}
      </BoardFrame>

      {detailMounted ? (
        <ElectionDetailDialog
          communityId={communityId}
          electionId={selectedElectionId}
          isAdmin={isAdmin}
          canAdminister={canAdminister}
          userId={userId}
          open={selectedElectionId !== null}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedElectionId(null);
            }
          }}
        />
      ) : null}
    </>
  );
}

function ElectionCard({
  communityId,
  election,
  canAdminister,
  onOpen,
}: {
  communityId: number;
  election: {
    id: number;
    title: string;
    description: string | null;
    opensAt: string;
    closesAt: string;
    status: string;
  };
  canAdminister: boolean;
  onOpen: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article
      className="cursor-pointer rounded-md border border-edge bg-surface-card p-4 transition-colors hover:border-interactive"
      onClick={() => setExpanded((current) => !current)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setExpanded((current) => !current);
        }
      }}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="text-base font-semibold text-content">{election.title}</h2>
          {election.description ? (
            <p className="text-sm text-content-secondary">{election.description}</p>
          ) : null}
          <p className="text-xs text-content-secondary">
            Opens {formatInCommunityTimezone(election.opensAt, VIEWER_ZONE)} and closes {formatInCommunityTimezone(election.closesAt, VIEWER_ZONE)}
          </p>
        </div>
        <div className="shrink-0">
          <StatusGlyph kind={electionStatus(election.status).kind} label={electionStatus(election.status).word} />
        </div>
      </div>

      {expanded ? (
        <div className="mt-4 space-y-3 border-t border-edge pt-4">
          <ElectionReceiptSummary communityId={communityId} electionId={election.id} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={(event) => {
                event.stopPropagation();
                onOpen();
              }}
            >
              View Details
            </Button>
            {canAdminister && election.status === 'draft' ? (
              <EligibilitySnapshotButton communityId={communityId} electionId={election.id} />
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}
