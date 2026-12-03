'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Skeleton } from '@/components/ui/skeleton';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { KeyFigureBand, type KeyFigure } from '@propertypro/ui/components/shared/key-figure-band';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { SectionError } from '@propertypro/ui/components/shared/section';
import { useComplianceChecklist } from '@/hooks/use-compliance-checklist';
import { useComplianceMutations } from '@/hooks/use-compliance-mutations';
import { buildComplianceSummary, sortByPriority } from '@/lib/utils/compliance-calculator';
import { ComplianceDetailPanel } from './compliance-detail-panel';
import { ComplianceOnboarding } from './compliance-onboarding';
import { ComplianceActivityFeed } from './compliance-activity-feed';
import { ComplianceQueue } from './compliance-queue';
import { matchesFilter } from './compliance-pill-mapping';
import type { FilterKey } from './compliance-pill-mapping';
import { getTemplateDocumentCategory } from './compliance-visibility';
import { hasBoardDesignation, type BoardDesignation, type CommunityType } from '@propertypro/shared';
import type { ChecklistItemData } from './compliance-checklist-item';
import { isComplianceFirstRun } from '@/lib/compliance/first-run';
import { isPostedLate } from '@/lib/meetings/meeting-status';

// Each renders only conditionally (a new community's first run; a dialog opened
// on demand), so their code — the illustration kit among it — loads only then.
// Static imports put the page 104 KiB over its hard perf budget.
const ComplianceFirstRun = dynamic(() => import('./compliance-first-run').then((m) => m.ComplianceFirstRun), {
  loading: () => <Skeleton className="h-96 w-full" />,
});
const UploadDocumentModal = dynamic(() => import('./upload-document-modal').then((m) => m.UploadDocumentModal));
const LinkDocumentModal = dynamic(() => import('./link-document-modal').then((m) => m.LinkDocumentModal));
const NotApplicableDialog = dynamic(() =>
  import('@/components/website-home/records/not-applicable-dialog').then((m) => m.NotApplicableDialog),
);

// 'manager' = operational (CAM) audience view; 'board' = board audience view.
// The label stays "CAM view" (Community Association Manager is the Florida term);
// only the internal value is v3-neutral so it carries no legacy-role vocabulary.
type ViewMode = 'manager' | 'board';

/** Set when the association is below the website-posting rule's size threshold. */
export interface BelowPostingThreshold {
  unitCount: number;
  minUnits: number;
  unitNoun: string;
  statute: string;
}

export interface ComplianceCommandCenterProps {
  communityId: number;
  isAdmin: boolean;
  designation: BoardDesignation | null;
  canWrite: boolean;
  belowPostingThreshold?: BelowPostingThreshold | null;
  /** The community's IANA time zone, for the activity history's times and deadline stamps. */
  timeZone: string;
  /** For the first run's legal sentence (statute and size threshold come from the shared table). */
  communityType?: CommunityType;
}

function defaultView(designation: BoardDesignation | null): ViewMode {
  return hasBoardDesignation(designation) ? 'board' : 'manager';
}

function showToggle(isAdmin: boolean, designation: BoardDesignation | null): boolean {
  return isAdmin || hasBoardDesignation(designation);
}

export function ComplianceCommandCenter({
  communityId,
  isAdmin,
  designation,
  canWrite,
  belowPostingThreshold = null,
  timeZone,
  communityType,
}: ComplianceCommandCenterProps) {
  const storageKey = `compliance.audienceView.${communityId}`;

  const [view, setView] = useState<ViewMode>(() => {
    // Guard SSR: this client component is server-rendered for the initial HTML,
    // where `window` is undefined. Matches the codebase's typeof-window pattern
    // (e.g. ViewToggle, query-provider) — reads persisted state only in the browser.
    if (typeof window === 'undefined') return defaultView(designation);
    const stored = window.localStorage.getItem(storageKey);
    if (stored === 'board') return 'board';
    // Any other stored preference resolves to the manager view. This also
    // migrates the pre-v3 operational-view token seamlessly — the retired value
    // can't be named here without tripping guard:legacy-roles, and it mapped to
    // this same manager view anyway.
    if (stored) return 'manager';
    return defaultView(designation);
  });

  useEffect(() => {
    window.localStorage.setItem(storageKey, view);
  }, [storageKey, view]);

  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [uploadItem, setUploadItem] = useState<ChecklistItemData | null>(null);
  const [linkItem, setLinkItem] = useState<ChecklistItemData | null>(null);
  const [notApplicableItem, setNotApplicableItem] = useState<ChecklistItemData | null>(null);
  const { data: items = [], isLoading, error, refetch } = useComplianceChecklist(communityId);
  const mutations = useComplianceMutations(communityId);

  // "Re-link or replace" and "Upload current document" put a new file on a
  // record that may already have one: that is a replacement on purpose. The
  // route refuses a file another record already has, and says so.
  function linkChosen(item: ChecklistItemData, documentId: number, receivedAt?: string, dateEdited?: boolean) {
    mutations.linkDocument.mutate(
      { itemId: item.id, documentId, replace: item.documentId != null, receivedAt, dateEdited },
      { onError: (err) => toast.error(err.message) },
    );
  }

  const summary = useMemo(() => buildComplianceSummary(items, new Date()), [items]);
  // What is owed now, by the record's clock (the same word the rows show): an
  // `overdue` status posted late is not owed, and an aged-out record is, whatever
  // its status says. Each row counts once. The Overdue figure's value stays the
  // status count so it matches the Overdue filter.
  const owedCount = useMemo(
    () =>
      items.filter((i) => {
        const clock = i.clock;
        if (clock?.state === 'out_of_window') return true;
        return i.status === 'overdue' && !(clock && isPostedLate(clock));
      }).length,
    [items],
  );
  // Day one: nothing posted, nothing overdue. A calm countdown, not the
  // dashboard's 0% and "requirements are now in effect" (audit F-6).
  // Ends as soon as anything is due within 7 days: that warning must show.
  const firstRun = useMemo(
    () => isComplianceFirstRun(items as ChecklistItemData[]) && summary.postingWindowsDueSoonCount === 0,
    [items, summary.postingWindowsDueSoonCount],
  );

  // Ref tracks which selectedId we already scrolled to, so we only trigger
  // the scrollIntoView behavior when the selection actually changes (not on
  // every re-render). Initialized to null so the very first selection does
  // NOT scroll (the row may not yet be in the DOM on initial mount).
  const selectedRowRef = useRef<number | null>(null);
  const selectedItem = useMemo(
    () => (selectedId != null ? items.find((i) => i.id === selectedId) ?? null : null),
    [items, selectedId],
  );
  const isSelectedHidden = useMemo(
    () => selectedItem !== null && !matchesFilter(selectedItem, filter),
    [selectedItem, filter],
  );

  // Initial selection: pick the first item by priority. Fallback: if the
  // selected item disappears entirely (e.g., removed from data), pick the
  // new top item.
  useEffect(() => {
    if (items.length > 0 && selectedId === null) {
      const first = sortByPriority(items)[0];
      if (first) setSelectedId(first.id);
    }
    if (selectedId !== null && !items.some((i) => i.id === selectedId)) {
      setSelectedId(sortByPriority(items)[0]?.id ?? null);
    }
  }, [items, selectedId]);

  // Scroll the selected row into view after layout settles when selection changes.
  useEffect(() => {
    if (selectedId == null || selectedRowRef.current === selectedId) return;
    selectedRowRef.current = selectedId;
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-row-id="${selectedId}"]`);
      if (row && 'scrollIntoView' in row) (row as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
  }, [selectedId]);

  const actions = (
    <div className="flex items-center gap-2">
      {showToggle(isAdmin, designation) && (
        <div role="group" aria-label="Audience view" className="inline-flex rounded-sm border border-edge-control p-0.5">
          <button
            type="button"
            aria-pressed={view === 'manager'}
            onClick={() => setView('manager')}
            className={`px-3 py-1.5 text-sm rounded ${view === 'manager' ? 'bg-surface-muted text-content font-medium' : 'text-content-secondary'}`}
          >CAM view</button>
          <button
            type="button"
            aria-pressed={view === 'board'}
            onClick={() => setView('board')}
            className={`px-3 py-1.5 text-sm rounded ${view === 'board' ? 'bg-surface-muted text-content font-medium' : 'text-content-secondary'}`}
          >Board view</button>
        </div>
      )}
      {canWrite && (
        <Button
          variant="outline"
          disabled={selectedItem === null}
          onClick={() => {
            if (selectedItem) setUploadItem(selectedItem);
          }}
        >
          Upload record
        </Button>
      )}
    </div>
  );

  const banner = belowPostingThreshold ? (
    <AlertBanner
      status="info"
      variant="subtle"
      title="Website posting is recommended for this association, not required"
      description={`Florida's website-posting rule (${belowPostingThreshold.statute}) applies to associations with ${belowPostingThreshold.minUnits} or more ${belowPostingThreshold.unitNoun}; this one has ${belowPostingThreshold.unitCount}. These items carry no posting deadline and can't become overdue. Official records must still be kept.`}
    />
  ) : // The alarm is for real urgency: something overdue or due within 7 days
  // (audit F-6). A board-action record alone is listed, not alarmed.
  !error && !firstRun && (owedCount > 0 || summary.postingWindowsDueSoonCount > 0) ? (
    <AlertBanner
      status="warning"
      variant="subtle"
      title="Requirements are now in effect"
      description={
        <>
          Tracking is active for required records, posting windows, and board approvals.{' '}
          <strong className="font-semibold">
            {view === 'board'
              ? `${summary.needsBoardActionCount} need board action`
              : `${owedCount + summary.postingWindowsDueSoonCount} need attention`}
          </strong>
        </>
      }
    />
  ) : undefined;

  const figures: KeyFigure[] = [
    {
      label: 'Readiness',
      value: `${summary.readiness.percentage}%`,
      meta: `${summary.readiness.satisfied} of ${summary.readiness.applicableTotal} items satisfied`,
    },
    { label: 'Posting windows', value: summary.postingWindowsDueSoonCount, meta: 'Due inside 7 days' },
    {
      label: 'Overdue',
      value: summary.overdueCount,
      meta: 'Past deadline',
      ...(owedCount > 0
        ? { status: <StatusGlyph kind="overdue" label="Needs attention" /> }
        : {}),
    },
    { label: 'Needs board action', value: summary.needsBoardActionCount, meta: 'Approvals and reviews pending' },
  ];

  return (
    <PageLayout
      template="canvas"
      records="table"
      banner={banner}
      header={
        <PageHeader
          title="Compliance"
          description="Records and statutory requirements"
          // While the first run lists each record with its own action, the header's
          // "Upload record" (which acts on an auto-selected record) steps aside.
          actions={firstRun || error ? undefined : actions}
        />
      }
    >
      <div className="flex flex-col gap-5">
        {error ? (
          <SectionError message="Couldn't load compliance records. Something went wrong while loading your compliance data." onRetry={() => void refetch()} />
        ) : (
          <>
          {isLoading ? (
            <div
              role="status"
              aria-label="Loading compliance dashboard"
              className="flex flex-col gap-6"
            >
              <Skeleton className="h-20 w-full rounded-md" />
              <div className="cq">
                <div className="grid gap-6 cq-xl:grid-cols-[minmax(0,1fr)_340px]">
                  <Skeleton className="h-96 rounded-[var(--radius-md)]" />
                  <Skeleton className="h-96 rounded-[var(--radius-md)]" />
                </div>
              </div>
            </div>
          ) : items.length === 0 ? (
            // The record list is created with the community and the page fills
            // any gap for a manager, so an empty list means it isn't ready yet.
            <AlertBanner
              status="info"
              variant="subtle"
              title="Your record list isn't ready yet"
              description="It's created with your community. Try again in a moment."
              action={
                <Button size="sm" variant="outline" onClick={() => void refetch()}>
                  Try again
                </Button>
              }
            />
          ) : firstRun ? (
            <ComplianceFirstRun
              communityId={communityId}
              communityType={communityType}
              items={items as ChecklistItemData[]}
              canWrite={canWrite}
              clockOff={belowPostingThreshold !== null}
              timeZone={timeZone}
              onUpload={(item) => setUploadItem(item)}
              onNotApplicable={(item) => setNotApplicableItem(item)}
            />
          ) : (
            <>
              <section aria-label="Compliance summary">
                <KeyFigureBand figures={figures} />
              </section>

              <ComplianceOnboarding communityId={communityId} items={items as ChecklistItemData[]} onUpload={(item) => setUploadItem(item as ChecklistItemData)} />

              {/* The panel sits beside the queue only when THIS box is 1280px wide, not the
                  window: an open sidebar takes about 300px, so at a 1536px window the panel
                  pushed the row actions out of the table. */}
              <div className="cq">
                <div className="grid gap-6 cq-xl:grid-cols-[minmax(0,1fr)_340px]">
                  <ComplianceQueue
                    items={items as ChecklistItemData[]}
                    canWrite={canWrite}
                    designation={designation}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onUpload={(item) => setUploadItem(item)}
                    onLink={(item) => setLinkItem(item)}
                    onView={(item) => {
                      if (item.documentId) {
                        window.open(`/documents/${item.documentId}?communityId=${communityId}`, '_blank', 'noopener');
                      }
                    }}
                    onMarkApplicable={(item) => mutations.markApplicable.mutate({ itemId: item.id })}
                    filter={filter}
                    onFilterChange={setFilter}
                    timeZone={timeZone}
                  />
                  <ComplianceDetailPanel
                    item={selectedItem}
                    timeZone={timeZone}
                    communityId={communityId}
                    canWrite={canWrite}
                    designation={designation}
                    onUpload={(item) => setUploadItem(item)}
                    onLink={(item) => setLinkItem(item)}
                    onView={(item) => {
                      if (item.documentId) {
                        window.open(`/documents/${item.documentId}?communityId=${communityId}`, '_blank', 'noopener');
                      }
                    }}
                    onMarkApplicable={(item) => mutations.markApplicable.mutate({ itemId: item.id })}
                    onMarkNotApplicable={(item) => setNotApplicableItem(item)}
                    isSelectedHidden={isSelectedHidden}
                    onClearFilter={() => setFilter('all')}
                  />
                </div>
              </div>
            </>
          )}

          {uploadItem && (
            <UploadDocumentModal
              communityId={communityId}
              defaultTitle={uploadItem.title}
              categoryName={getTemplateDocumentCategory(uploadItem.templateKey, uploadItem.category)}
              // This page links the upload to the record the person chose, so the
              // server must not link it to another record first.
              skipAutoLink
              onUploaded={(documentId) => {
                linkChosen(uploadItem, documentId);
                setUploadItem(null);
              }}
              onClose={() => setUploadItem(null)}
            />
          )}
          {notApplicableItem && (
            <NotApplicableDialog
              communityId={communityId}
              item={{ itemId: notApplicableItem.id, templateKey: notApplicableItem.templateKey, title: notApplicableItem.title }}
              onDone={() => setNotApplicableItem(null)}
            />
          )}
          {linkItem && (
            <LinkDocumentModal
              communityId={communityId}
              onSelect={(documentId, receivedAt, dateEdited) => {
                linkChosen(linkItem, documentId, receivedAt, dateEdited);
                setLinkItem(null);
              }}
              onClose={() => setLinkItem(null)}
            />
          )}

          <section id="compliance-activity-feed">
            <ComplianceActivityFeed communityId={communityId} timeZone={timeZone} />
          </section>
          </>
        )}
      </div>
    </PageLayout>
  );
}

export default ComplianceCommandCenter;
