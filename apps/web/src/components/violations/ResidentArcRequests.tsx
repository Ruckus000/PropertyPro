'use client';

/**
 * A resident's own ARC applications, with the withdraw action, on the page kit.
 *
 * Separate from `ArcSubmissionsTab` rather than a role-conditional inside it:
 * the two views answer different questions. A reviewer needs a queue with
 * status filters and counts across the whole community; a resident needs "where
 * did mine get to", usually for one or two rows. Merging them would mean a
 * component branching on role in its filters, its columns and its actions.
 *
 * Requests stay cards, not `RecordRow`s: a row has no place for the rule
 * reference, the committee notes and Withdraw, and HB 1203 makes the first two
 * the substance of a denial.
 *
 * The list is scoped by the server — `/api/v1/arc` filters to the caller's own
 * units for a resident role — so this renders whatever it is given without
 * doing any filtering of its own. That list is per UNIT, so a household member
 * sees requests a co-owner filed; Withdraw is offered only on the viewer's own
 * (the withdraw service refuses anyone but the submitter).
 */
import { useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionError,
  SectionFirstRun,
} from '@propertypro/ui/components/shared/section';
import type { AccessSentence } from '@propertypro/ui/components/shared/side-panel';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useArcSubmissions,
  useWithdrawArcSubmission,
  type ArcSubmission,
} from '@/hooks/use-arc';
import { allowedArcActions } from '@/lib/violations/arc-actions';
import { STATUS_GLYPH, STATUS_LABELS } from './arc-status';
import { formatShortDate } from '@/lib/utils/format-date';

interface ResidentArcRequestsProps {
  communityId: number;
  /** The signed-in user — Withdraw shows only on requests they submitted. */
  userId: string;
  /** Built by the server page with describeAccess. */
  about?: AccessSentence;
}

export function ResidentArcRequests({ communityId, userId, about }: ResidentArcRequestsProps) {
  const { data: submissions, isLoading, isError, refetch } = useArcSubmissions(communityId);
  const withdrawMutation = useWithdrawArcSubmission(communityId);
  const [pendingId, setPendingId] = useState<number | null>(null);

  const newRequestHref = `/arc-requests/new?communityId=${communityId}`;
  const isFirstRun = !isLoading && !isError && (!submissions || submissions.length === 0);
  const hasCards = !isLoading && !isError && !isFirstRun;

  async function handleWithdraw(submission: ArcSubmission) {
    if (!window.confirm(`Withdraw "${submission.title}"? This cannot be undone.`)) {
      return;
    }
    setPendingId(submission.id);
    try {
      await withdrawMutation.mutateAsync({ id: submission.id });
      toast.success('Request withdrawn.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to withdraw this request.');
    } finally {
      setPendingId(null);
    }
  }

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <div className="space-y-3 px-4 py-3" role="status" aria-label="Loading your requests">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (isError) {
    // Before the empty check, not after: a failed fetch also leaves `submissions`
    // undefined, and falling through would tell a resident whose request is
    // sitting in the queue that they have never submitted one — inviting them to
    // submit it twice.
    body = (
      <SectionError
        message="We couldn't load your requests. This is a problem on our end, not with your submissions. Please try again."
        onRetry={() => void refetch()}
      />
    );
  } else if (!submissions || submissions.length === 0) {
    body = (
      <SectionFirstRun
        title="No architectural requests yet"
        headingLevel={2}
        description="Planning an exterior change — paint, a fence, new windows? Submit it here before work begins and keep the approval on record."
        action={
          <Button asChild>
            <Link href={newRequestHref}>Start a request</Link>
          </Button>
        }
      />
    );
  } else {
    body = (
      <ul className="space-y-3">
        {submissions.map((submission) => {
          const canWithdraw =
            submission.submittedByUserId === userId &&
            allowedArcActions(submission.status).includes('withdraw');
          return (
            <li
              key={submission.id}
              className="rounded-md border border-edge bg-surface-card p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-content">{submission.title}</h2>
                  <p className="mt-1 text-xs text-content-secondary">
                    {submission.projectType} · {submission.unitLabel ?? `Unit #${submission.unitId}`} · Submitted{' '}
                    {formatShortDate(submission.createdAt)}
                  </p>
                </div>
                <StatusGlyph
                  kind={STATUS_GLYPH[submission.status]}
                  label={STATUS_LABELS[submission.status] ?? submission.status}
                />
              </div>

              <p className="mt-3 whitespace-pre-wrap text-sm text-content-secondary">
                {submission.description}
              </p>

              {/*
                Rule reference ABOVE the notes, as in the reviewer's view
                (ArcSubmissionsTab): on a denial it is the part HB 1203 requires
                (§720.3035), and the owner should not have to find it in prose.
              */}
              {submission.ruleReference && (
                <div className="mt-3 rounded-md bg-surface-hover px-3 py-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-content-secondary">
                    {submission.status === 'denied' ? 'Rule or covenant relied on' : 'Rule reference'}
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-content">
                    {submission.ruleReference}
                  </p>
                </div>
              )}

              {/*
                Shown to the resident whenever it exists, not only on a denial.
                HB 1203 makes the written reason the substance of a denial, and a
                resident who cannot read it has to ring the office to find out why.
              */}
              {submission.reviewNotes && (
                <div className="mt-3 rounded-md bg-surface-hover px-3 py-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-content-secondary">
                    Committee notes
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-content">
                    {submission.reviewNotes}
                  </p>
                </div>
              )}

              {canWithdraw && (
                <div className="mt-3 flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleWithdraw(submission)}
                    loading={pendingId === submission.id}
                  >
                    Withdraw
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <PageLayout
      template="list"
      records="cards"
      header={
        <PageHeader
          title="ARC Requests"
          icon={<ClipboardCheck />}
          description="Request approval for exterior changes to your home, and track where each request stands."
          actions={
            // The first-run block owns the one action while there is nothing to list,
            // and a failed load must not invite a second submission.
            isFirstRun || isError ? undefined : (
              <Button asChild>
                <Link href={newRequestHref}>New request</Link>
              </Button>
            )
          }
        />
      }
      // "About" alone is not drawn as a panel: PageLayout puts the sentence under the header.
      panel={{ template: 'list', about }}
    >
      {/* Cards carry their own borders, so the section draws none; the states keep the box. */}
      <Section bare={hasCards} aria-busy={isLoading}>
        {body}
      </Section>
    </PageLayout>
  );
}
