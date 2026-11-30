'use client';

/**
 * The reviewer's ARC queue on the page kit: a status filter over a list of
 * rows. Each title opens the Review slide-over, which holds the read-only
 * detail and the decision form.
 */
import { useMemo, useRef, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { RecordList, RecordRow } from '@propertypro/ui/components/shared/record-row';
import {
  Section,
  SectionError,
  SectionFirstRun,
  SectionToolbar,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/shared/page-header';
import { QuickFilterTabs } from '@/components/shared/quick-filter-tabs';
import { SlideOverPanel } from '@/components/shared/slide-over-panel';
import { Skeleton } from '@/components/ui/skeleton';
import { useArcSubmissions, type ArcSubmission, type ArcSubmissionStatus } from '@/hooks/use-arc';
import { cn } from '@/lib/utils';
import { ArcDecisionForm } from './ArcDecisionForm';
import { STATUS_BADGE_CLASSES, STATUS_GLYPH, STATUS_LABELS } from './arc-status';
import { formatShortDate } from '@/lib/utils/format-date';

/** The first line of a free-text description, for a row's preview. */
function firstLine(text: string): string | undefined {
  const line = text.split('\n').find((l) => l.trim() !== '');
  return line?.trim();
}

/* ─────── Component ─────── */

interface ArcSubmissionsTabProps {
  communityId: number;
}

const STATUS_TABS = [
  { label: 'All', value: 'all' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Under Review', value: 'under_review' },
  { label: 'Approved', value: 'approved' },
  { label: 'Denied', value: 'denied' },
];

// A title that opens a panel is a button: 44px tall below 768px.
const TITLE_BUTTON =
  'inline-flex min-h-11 max-w-full items-center rounded-sm text-left font-medium text-content hover:underline md:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2';

export function ArcSubmissionsTab({ communityId }: ArcSubmissionsTabProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedSubmission, setSelectedSubmission] = useState<ArcSubmission | null>(null);
  // The slide-over has no Radix trigger, so on close focus would fall to <body>.
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const filterBarRef = useRef<HTMLDivElement | null>(null);

  function returnFocus(event: Event) {
    event.preventDefault();
    const opener = openerRef.current;
    if (opener?.isConnected) {
      opener.focus();
    } else {
      // The row left the current filter (a decision moved it): the active tab is the next stop.
      filterBarRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    }
  }

  const apiFilter =
    statusFilter === 'all'
      ? undefined
      : { status: statusFilter as ArcSubmissionStatus };

  // Counts come from the whole queue, never from the filtered read: counting the
  // "Approved" rows reported 0 Submitted while requests were waiting. Under "All"
  // this is the same query. Not known yet (or failed) means no counts, not zeros.
  const { data: queue } = useArcSubmissions(communityId);
  const { data: submissions, isLoading, isError, refetch } = useArcSubmissions(
    communityId,
    apiFilter,
  );

  const filterTabs = useMemo(() => {
    if (!queue) return STATUS_TABS;
    return STATUS_TABS.map((tab) => ({
      ...tab,
      count:
        tab.value === 'all'
          ? queue.length
          : queue.filter((submission) => submission.status === tab.value).length,
    }));
  }, [queue]);

  const rows = submissions ?? [];
  // Nothing at all in the queue (not merely nothing under a filter): the first-run block.
  const isFirstRun = !isLoading && !isError && statusFilter === 'all' && rows.length === 0;

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <div className="space-y-3 px-4 py-3" role="status" aria-label="Loading ARC requests">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (isError) {
    // Ahead of the tabs and the rows, both of which report a failed fetch as an
    // empty queue: `data` is undefined either way, so the list would read
    // "No ARC submissions found." and every tab count would render 0. A reviewer
    // who reads that as a clear queue stops checking, and submissions sit
    // unanswered past the review window the declaration sets.
    body = (
      <SectionError
        message="We couldn't load the ARC queue. Submissions may be waiting, so please try again rather than treating the queue as empty."
        onRetry={() => void refetch()}
      />
    );
  } else if (isFirstRun) {
    body = (
      <SectionFirstRun
        title="No ARC submissions found."
        headingLevel={2}
        description="When a resident submits an architectural request it appears here for review."
      />
    );
  } else {
    body = (
      <>
        <SectionToolbar
          filters={
            <div ref={filterBarRef}>
              <QuickFilterTabs
                tabs={filterTabs}
                active={statusFilter}
                onChange={setStatusFilter}
                tone="ink"
              />
            </div>
          }
        />
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3 px-4 py-6">
            <p className="text-sm text-content-secondary">No ARC submissions match this filter.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setStatusFilter('all')}>
              Show all
            </Button>
          </div>
        ) : (
          <RecordList>
            {rows.map((submission) => (
              <RecordRow
                key={submission.id}
                lead={
                  <StatusGlyph
                    kind={STATUS_GLYPH[submission.status]}
                    label={STATUS_LABELS[submission.status] ?? submission.status}
                    hideLabel
                  />
                }
                title={
                  <button
                    type="button"
                    onClick={(e) => {
                      openerRef.current = e.currentTarget;
                      setSelectedSubmission(submission);
                    }}
                    className={TITLE_BUTTON}
                  >
                    <span className="truncate">{submission.title}</span>
                  </button>
                }
                preview={firstLine(submission.description)}
                statusWord={STATUS_LABELS[submission.status] ?? submission.status}
                meta={[
                  submission.projectType,
                  submission.unitLabel ?? `Unit #${submission.unitId}`,
                  formatShortDate(submission.createdAt),
                ]}
              />
            ))}
          </RecordList>
        )}
      </>
    );
  }

  return (
    <PageLayout
      template="list"
      records="rows"
      header={
        <PageHeader
          title="ARC Requests"
          icon={<ClipboardCheck />}
          description="Review architectural review submissions for your community."
        />
      }
    >
      <Section aria-busy={isLoading}>{body}</Section>

      {/* Detail Slide-Over */}
      <SlideOverPanel
        open={selectedSubmission !== null}
        onClose={() => setSelectedSubmission(null)}
        title={selectedSubmission?.title ?? 'ARC Submission'}
        description={`${selectedSubmission?.unitLabel ?? `Unit #${selectedSubmission?.unitId ?? ''}`} - ${selectedSubmission?.projectType ?? ''}`}
        width="md"
        onCloseAutoFocus={returnFocus}
      >
        {selectedSubmission && (
          <>
            <ArcDetailContent submission={selectedSubmission} />
            {/*
              The decision form lives below the read-only detail rather than in
              its own screen: a reviewer decides while reading the request, and
              the HB 1203 written reason should be written with the description
              still in view.
            */}
            <div className="mt-6">
              <ArcDecisionForm
                submission={selectedSubmission}
                communityId={communityId}
                onComplete={() => setSelectedSubmission(null)}
              />
            </div>
          </>
        )}
      </SlideOverPanel>
    </PageLayout>
  );
}

/* ─────── Detail Panel Content ─────── */

function ArcDetailContent({ submission }: { submission: ArcSubmission }) {
  return (
    <div className="space-y-6">
      {/* Status */}
      <div>
        <h3 className="text-sm font-medium text-content-secondary">Status</h3>
        <Badge
          variant="outline"
          className={cn('mt-1 capitalize', STATUS_BADGE_CLASSES[submission.status])}
        >
          {STATUS_LABELS[submission.status] ?? submission.status}
        </Badge>
      </div>

      {/* Description */}
      <div>
        <h3 className="text-sm font-medium text-content-secondary">Description</h3>
        <p className="mt-1 text-sm whitespace-pre-wrap">{submission.description}</p>
      </div>

      {/* Dates */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <h3 className="text-sm font-medium text-content-secondary">
            Est. Start Date
          </h3>
          <p className="mt-1 text-sm">
            {submission.estimatedStartDate
              ? formatShortDate(submission.estimatedStartDate)
              : '-'}
          </p>
        </div>
        <div>
          <h3 className="text-sm font-medium text-content-secondary">
            Est. Completion
          </h3>
          <p className="mt-1 text-sm">
            {submission.estimatedCompletionDate
              ? formatShortDate(submission.estimatedCompletionDate)
              : '-'}
          </p>
        </div>
      </div>

      {/*
        Rule reference — shown ABOVE the notes, because on a denial this is the
        part the statute actually requires (§720.3035, as amended by HB 1203).
        An owner reading a denial should not have to hunt for the citation in
        prose.
      */}
      {submission.ruleReference && (
        <div>
          <h3 className="text-sm font-medium text-content-secondary">
            {submission.status === 'denied' ? 'Rule or covenant relied on' : 'Rule reference'}
          </h3>
          <p className="mt-1 text-sm whitespace-pre-wrap">
            {submission.ruleReference}
          </p>
        </div>
      )}

      {/* Review Notes */}
      {submission.reviewNotes && (
        <div>
          <h3 className="text-sm font-medium text-content-secondary">
            Review Notes
          </h3>
          <p className="mt-1 text-sm whitespace-pre-wrap">
            {submission.reviewNotes}
          </p>
        </div>
      )}

      {/* Decision */}
      {submission.decidedAt && (
        <div>
          <h3 className="text-sm font-medium text-content-secondary">
            Decided
          </h3>
          <p className="mt-1 text-sm">
            {formatShortDate(submission.decidedAt)}
          </p>
        </div>
      )}

      {/* Submitted */}
      <div>
        <h3 className="text-sm font-medium text-content-secondary">
          Submitted
        </h3>
        <p className="mt-1 text-sm">{formatShortDate(submission.createdAt)}</p>
      </div>
    </div>
  );
}
