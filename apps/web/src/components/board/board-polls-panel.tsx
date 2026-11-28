'use client';

/**
 * Board > Polls on the page kit: the Community Board frame (title, tabs), one
 * card per poll, and "Create Poll" for managers. A poll's results stay hidden
 * until the viewer has voted or the poll has ended.
 */
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Section, SectionError, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { BoardFrame } from '@/components/board/board-chrome';
import { PollResultsSection } from '@/components/board/polls/poll-results-section';
import { PollVotingSection } from '@/components/board/polls/poll-voting-section';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatInCommunityTimezone } from '@/lib/utils/format-date';
import { getEmptyStateConfig } from '@/lib/constants/empty-states';
import { useBoardPollMyVote, useBoardPolls } from '@/hooks/use-board';

// The board shows no community time zone, so times read in the viewer's own (no seconds).
const VIEWER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const POLLS_EMPTY = getEmptyStateConfig('no_board_polls');

// Only managers open it, so it loads on demand (perf-check budget).
const CreatePollDialog = dynamic(
  () => import('@/components/board/polls/create-poll-dialog').then((m) => m.CreatePollDialog),
  { loading: () => <p role="status" className="sr-only">Loading the poll form</p> },
);

interface BoardPollsPanelProps {
  communityId: number;
  isAdmin: boolean;
}

export function BoardPollsPanel({ communityId, isAdmin }: BoardPollsPanelProps) {
  const query = useBoardPolls(communityId);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  // Mounted on first open and kept, so it animates closed and a half-typed draft survives.
  const [dialogMounted, setDialogMounted] = useState(false);
  const polls = query.data ?? [];
  const isFirstRun = query.isSuccess && polls.length === 0;

  const createButton = isAdmin ? (
    <Button type="button" onClick={() => {
        setDialogMounted(true);
        setCreateDialogOpen(true);
      }}>
      Create Poll
    </Button>
  ) : null;

  return (
    <>
      <BoardFrame
        records="cards"
        description="Vote on questions from the board and see how your neighbors voted."
        // The first-run block owns the one action while there is nothing to list.
        actions={isFirstRun ? undefined : (createButton ?? undefined)}
      >
        {query.isPending ? (
          <Section bare>
            <div className="space-y-3" role="status" aria-label="Loading polls">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </Section>
        ) : query.isError ? (
          <Section>
            <SectionError
              message={`We couldn't load board polls. ${
                query.error instanceof Error ? query.error.message : 'Please try again.'
              }`}
              onRetry={() => void query.refetch()}
            />
          </Section>
        ) : isFirstRun ? (
          <Section>
            <SectionFirstRun
              headingLevel={2}
              title={POLLS_EMPTY.title}
              description={POLLS_EMPTY.description}
              action={createButton ?? undefined}
            />
          </Section>
        ) : (
          <Section bare className="space-y-4">
            {polls.map((poll) => (
              <article
                key={poll.id}
                aria-labelledby={`poll-${poll.id}-title`}
                className="space-y-4 rounded-md border border-edge bg-surface-card p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <h2 id={`poll-${poll.id}-title`} className="text-base font-semibold text-content">
                      {poll.title}
                    </h2>
                    {poll.description ? (
                      <p className="text-sm text-content-secondary">{poll.description}</p>
                    ) : null}
                    {poll.endsAt ? (
                      <p className="text-xs text-content-secondary">
                        Ends {formatInCommunityTimezone(poll.endsAt, VIEWER_ZONE)}
                      </p>
                    ) : null}
                  </div>
                  <div className="shrink-0">
                    <StatusGlyph
                      kind={poll.isActive ? 'in-progress' : 'done'}
                      label={poll.isActive ? 'Open' : 'Closed'}
                    />
                  </div>
                </div>

                <PollVotingSection
                  communityId={communityId}
                  pollId={poll.id}
                  options={poll.options}
                  pollType={poll.pollType}
                  isActive={poll.isActive}
                />

                <PollResultsGate communityId={communityId} pollId={poll.id} isActive={poll.isActive} />
              </article>
            ))}
          </Section>
        )}
      </BoardFrame>

      {isAdmin && dialogMounted ? (
        <CreatePollDialog
          communityId={communityId}
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
        />
      ) : null}
    </>
  );
}

function PollResultsGate({
  communityId,
  pollId,
  isActive,
}: {
  communityId: number;
  pollId: number;
  isActive: boolean;
}) {
  const { data, isLoading } = useBoardPollMyVote(communityId, pollId);

  if (isLoading) {
    return <Skeleton className="h-20 w-full" />;
  }

  if (!isActive || data?.hasVoted) {
    return <PollResultsSection communityId={communityId} pollId={pollId} />;
  }

  return (
    <p className="text-sm text-content-secondary">
      Results will appear after you vote or when this poll ends.
    </p>
  );
}
