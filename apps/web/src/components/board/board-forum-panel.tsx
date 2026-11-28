'use client';

/**
 * Board > Forum on the page kit: the Community Board frame (title, tabs), one
 * row per thread linking to the thread's own page, and "New Thread" for every
 * member. The list API returns no author name or reply count, so a row shows
 * only what it has: the title, the first line, Pinned / Locked and the date.
 */
import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { RecordList, RecordRow } from '@propertypro/ui/components/shared/record-row';
import { Section, SectionError, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { BoardFrame } from '@/components/board/board-chrome';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatShortDate } from '@/lib/utils/format-date';
import { getEmptyStateConfig } from '@/lib/constants/empty-states';
import { useBoardForumThreads, type BoardForumThreadListItem } from '@/hooks/use-board';

const THREADS_EMPTY = getEmptyStateConfig('no_board_threads');

// Opened on demand, so it stays out of the page's first load (perf-check budget).
const CreateThreadDialog = dynamic(
  () => import('@/components/board/forum/create-thread-dialog').then((m) => m.CreateThreadDialog),
  { loading: () => <p role="status" className="sr-only">Loading the thread form</p> },
);

interface BoardForumPanelProps {
  communityId: number;
}

/** Pinned and Locked are the thread's states; a plain thread is just open. */
export function threadStatusWord(thread: Pick<BoardForumThreadListItem, 'isPinned' | 'isLocked'>): string {
  const words = [thread.isPinned ? 'Pinned' : null, thread.isLocked ? 'Locked' : null].filter(
    (word): word is string => word !== null,
  );
  return words.length > 0 ? words.join(' · ') : 'Open';
}

function firstLine(body: string): string {
  return body.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
}

export function BoardForumPanel({ communityId }: BoardForumPanelProps) {
  const query = useBoardForumThreads(communityId, { limit: 50, offset: 0 });
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  // Mounted on first open and kept, so it animates closed and a half-typed draft survives.
  const [dialogMounted, setDialogMounted] = useState(false);
  const threads = query.data ?? [];
  const isFirstRun = query.isSuccess && threads.length === 0;

  const newThreadButton = (
    <Button type="button" onClick={() => {
        setDialogMounted(true);
        setCreateDialogOpen(true);
      }}>
      New Thread
    </Button>
  );

  return (
    <>
      <BoardFrame
        records="rows"
        description="Start a conversation with your neighbors and the board."
        // The first-run block owns the one action while there is nothing to list.
        actions={isFirstRun ? undefined : newThreadButton}
      >
        <Section>
          {query.isPending ? (
            <div className="space-y-3 p-4" role="status" aria-label="Loading forum threads">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : query.isError ? (
            <SectionError
              message={`We couldn't load forum threads. ${
                query.error instanceof Error ? query.error.message : 'Please try again.'
              }`}
              onRetry={() => void query.refetch()}
            />
          ) : isFirstRun ? (
            <SectionFirstRun
              headingLevel={2}
              title={THREADS_EMPTY.title}
              description={THREADS_EMPTY.description}
              action={newThreadButton}
            />
          ) : (
            <RecordList aria-label="Forum threads">
              {threads.map((thread) => (
                <RecordRow
                  key={thread.id}
                  lead={null}
                  title={
                    <Link
                      href={`/communities/${communityId}/board/forum/${thread.id}`}
                      className="inline-flex min-h-11 max-w-full items-center rounded-sm font-medium text-content hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-0"
                    >
                      <span className="truncate">{thread.title}</span>
                    </Link>
                  }
                  statusWord={threadStatusWord(thread)}
                  meta={[formatShortDate(thread.createdAt)]}
                  preview={firstLine(thread.body)}
                />
              ))}
            </RecordList>
          )}
        </Section>
      </BoardFrame>

      {dialogMounted ? (
        <CreateThreadDialog
          communityId={communityId}
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
        />
      ) : null}
    </>
  );
}
