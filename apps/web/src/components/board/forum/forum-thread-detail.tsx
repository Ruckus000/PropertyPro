'use client';

import { useState } from 'react';
import { Loader2, MessagesSquare, Trash2 } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionError, SectionFirstRun, SectionHeader } from '@propertypro/ui/components/shared/section';
import { AlertBanner } from '@/components/shared/alert-banner';
import { StatusBadge } from '@/components/shared/status-badge';
import { PageHeader } from '@/components/shared/page-header';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatInCommunityTimezone } from '@/lib/utils/format-date';
import { useUserNames } from '@/hooks/use-user-names';
import {
  useBoardForumThread,
  useCreateForumReply,
  useDeleteForumReply,
  useUpdateForumThread,
} from '@/hooks/use-board';

// The board shows no community time zone, so times read in the viewer's own (no seconds).
const VIEWER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

interface ForumThreadDetailProps {
  communityId: number;
  threadId: number;
  currentUserId: string;
  isAdmin: boolean;
  canModerateReplies: boolean;
}

export function ForumThreadDetail({
  communityId,
  threadId,
  currentUserId,
  isAdmin,
  canModerateReplies,
}: ForumThreadDetailProps) {
  const { data, isLoading, error } = useBoardForumThread(communityId, threadId);
  const createReply = useCreateForumReply(communityId, threadId);
  const deleteReply = useDeleteForumReply(communityId, threadId);
  const updateThread = useUpdateForumThread(communityId, threadId);
  const userIds = data
    ? Array.from(
        new Set([
          data.thread.authorUserId,
          ...data.replies.map((reply) => reply.authorUserId),
        ]),
      )
    : [];
  const { getName } = useUserNames(communityId, userIds);
  const [replyBody, setReplyBody] = useState('');
  const [replyPendingRemoval, setReplyPendingRemoval] = useState<number | null>(null);

  // Every state keeps the page's frame, so the title and the way back are
  // there while the thread loads and when it cannot be shown.
  if (isLoading) {
    return (
      <PageLayout template="detail" header={<PageHeader title="Forum thread" icon={<MessagesSquare />} />}>
        <Section>
          <div className="space-y-4 p-4" role="status" aria-label="Loading thread">
            <Skeleton className="h-10 w-1/3" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Section>
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout template="detail" header={<PageHeader title="Forum thread" icon={<MessagesSquare />} />}>
        <Section>
          <SectionError
            message={`We couldn't load this thread. ${
              error instanceof Error ? error.message : 'Please try again.'
            }`}
          />
        </Section>
      </PageLayout>
    );
  }

  if (!data) {
    return (
      <PageLayout template="detail" header={<PageHeader title="Forum thread" icon={<MessagesSquare />} />}>
        <Section>
          <SectionFirstRun
            headingLevel={2}
            title="Thread not found"
            description="This discussion is unavailable."
          />
        </Section>
      </PageLayout>
    );
  }

  const { thread, replies } = data;

  return (
    <>
      <PageLayout
        template="detail"
        header={
          <PageHeader
            title={thread.title}
            icon={<MessagesSquare />}
            description={`Started by ${getName(thread.authorUserId)} · ${formatInCommunityTimezone(thread.createdAt, VIEWER_ZONE)}`}
            status={
              thread.isPinned || thread.isLocked ? (
                <span className="flex flex-wrap gap-2">
                  {thread.isPinned ? <StatusBadge status="submitted" label="Pinned" /> : null}
                  {thread.isLocked ? <StatusBadge status="closed" label="Locked" /> : null}
                </span>
              ) : undefined
            }
            actions={
              isAdmin ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    loading={updateThread.isPending && updateThread.variables?.isPinned !== undefined}
                    onClick={() => void updateThread.mutateAsync({ isPinned: !thread.isPinned })}
                  >
                    {thread.isPinned ? 'Unpin' : 'Pin'} Thread
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    loading={updateThread.isPending && updateThread.variables?.isLocked !== undefined}
                    onClick={() => void updateThread.mutateAsync({ isLocked: !thread.isLocked })}
                  >
                    {thread.isLocked ? 'Unlock' : 'Lock'} Thread
                  </Button>
                </>
              ) : undefined
            }
          />
        }
      >
        <div className="flex flex-col gap-5">
          {updateThread.error ? (
            <AlertBanner
              status="danger"
              variant="subtle"
              title="We couldn't update this thread."
              description={updateThread.error instanceof Error ? updateThread.error.message : 'Please try again.'}
            />
          ) : null}

          <Section>
            <p className="whitespace-pre-wrap p-4 text-sm leading-6 text-content">{thread.body}</p>
          </Section>

          <Section>
            <SectionHeader title="Replies" />
            {replies.length === 0 ? (
              <SectionFirstRun
                headingLevel={3}
                title="No replies yet"
                description="Be the first to continue this discussion."
              />
            ) : (
              <ul className="divide-y divide-edge">
                {replies.map((reply) => (
                  <li key={reply.id} className="px-4 py-3">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div className="min-w-0 flex-1 space-y-3">
                        {reply.deletedAt ? (
                          <div className="rounded-md border border-dashed border-edge bg-surface-subtle p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status="closed" label="Reply deleted" subtle />
                            </div>
                            <p className="mt-2 text-sm text-content-secondary">
                              The content has been hidden; conversation order is preserved.
                            </p>
                          </div>
                        ) : (
                          <p className="whitespace-pre-wrap text-sm leading-6 text-content">{reply.body}</p>
                        )}
                      </div>

                      {(canModerateReplies || reply.authorUserId === currentUserId) && !reply.deletedAt ? (
                        <Button
                          type="button"
                          variant="ghost"
                          className="shrink-0 px-3 text-content-secondary hover:bg-status-danger-bg hover:text-status-danger"
                          disabled={deleteReply.isPending}
                          loading={deleteReply.isPending && replyPendingRemoval === reply.id}
                          title="Delete reply"
                          onClick={() => setReplyPendingRemoval(reply.id)}
                        >
                          {!(deleteReply.isPending && replyPendingRemoval === reply.id) && (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                          Delete reply
                        </Button>
                      ) : null}
                    </div>
                    <p className="mt-3 text-xs text-content-secondary">
                      {getName(reply.authorUserId)} · {formatInCommunityTimezone(reply.createdAt, VIEWER_ZONE)}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {deleteReply.error && replyPendingRemoval === null ? (
              <div className="border-t border-edge p-4">
                <AlertBanner
                  status="danger"
                  variant="subtle"
                  title="We couldn't delete this reply."
                  description={deleteReply.error instanceof Error ? deleteReply.error.message : 'Please try again.'}
                />
              </div>
            ) : null}
          </Section>

          <Section>
            <SectionHeader title="Reply" />
            <div className="space-y-3 p-4">
              {createReply.error ? (
                <AlertBanner
                  status="danger"
                  variant="subtle"
                  title="We couldn't post this reply."
                  description={createReply.error instanceof Error ? createReply.error.message : 'Please try again.'}
                />
              ) : null}

              {thread.isLocked ? (
                <AlertBanner status="warning" variant="subtle" title="This thread is locked" description="Replies are disabled until a moderator unlocks the discussion." />
              ) : null}

              <Textarea
                value={replyBody}
                onChange={(event) => setReplyBody(event.target.value)}
                maxLength={8000}
                className="min-h-32"
                disabled={thread.isLocked || createReply.isPending}
                placeholder="Write your reply"
                aria-label="Reply"
              />

              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={thread.isLocked || replyBody.trim().length === 0}
                  loading={createReply.isPending}
                  onClick={() => {
                    void createReply.mutateAsync({ body: replyBody.trim() }).then(() => {
                      setReplyBody('');
                    });
                  }}
                >
                  Post Reply
                </Button>
              </div>
            </div>
          </Section>
        </div>
      </PageLayout>

      <AlertDialog
        open={replyPendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open && !deleteReply.isPending) {
            setReplyPendingRemoval(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete reply?</AlertDialogTitle>
            <AlertDialogDescription>
              This hides the reply for everyone and leaves a placeholder so the conversation still makes sense.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteReply.error && replyPendingRemoval !== null ? (
            <AlertBanner
              status="danger"
              variant="subtle"
              title="We couldn't delete this reply."
              description={deleteReply.error instanceof Error ? deleteReply.error.message : 'Please try again.'}
            />
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteReply.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-status-danger text-content-inverse hover:bg-[var(--red-900)]"
              disabled={deleteReply.isPending || replyPendingRemoval === null}
              onClick={(event) => {
                event.preventDefault();
                if (replyPendingRemoval === null) {
                  return;
                }
                void deleteReply.mutateAsync({ replyId: replyPendingRemoval }).then(() => {
                  setReplyPendingRemoval(null);
                });
              }}
            >
              {deleteReply.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Delete reply
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
