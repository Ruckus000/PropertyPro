'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Skeleton } from '@/components/ui/skeleton';
import { useComplianceChecklist } from '@/hooks/use-compliance-checklist';
import { useComplianceMutations } from '@/hooks/use-compliance-mutations';
import { buildComplianceSummary, sortByPriority } from '@/lib/utils/compliance-calculator';
import { ComplianceDetailPanel } from './compliance-detail-panel';
import { ComplianceOnboarding } from './compliance-onboarding';
import { ComplianceActivityFeed } from './compliance-activity-feed';
import { ComplianceQueue } from './compliance-queue';
import { matchesFilter } from './compliance-pill-mapping';
import type { FilterKey } from './compliance-pill-mapping';
import { UploadDocumentModal } from './upload-document-modal';
import { getTemplateDocumentCategory } from './compliance-visibility';
import { LinkDocumentModal } from './link-document-modal';
import { hasBoardDesignation, type BoardDesignation, type CommunityType } from '@propertypro/shared';
import type { ChecklistItemData } from './compliance-checklist-item';
import { isComplianceFirstRun } from '@/lib/compliance/first-run';

// Both render only conditionally (a new community's first run; a dialog opened
// on demand), so their code — the illustration kit among it — loads only then.
// Static imports put the page 104 KiB over its hard perf budget.
const ComplianceFirstRun = dynamic(() => import('./compliance-first-run').then((m) => m.ComplianceFirstRun), {
  loading: () => <Skeleton className="h-96 w-full" />,
});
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
  /** The community's IANA time zone, for the activity history's times. */
  timeZone?: string;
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

  if (error) {
    return (
      <AlertBanner
        status="danger"
        variant="subtle"
        title="Couldn't load compliance records"
        description="Something went wrong while loading your compliance data."
        action={
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-md bg-interactive px-4 py-2 text-sm font-medium text-content-inverse hover:bg-interactive-hover"
          >
            Retry
          </button>
        }
      />
    );
  }

  const actions = (
    <div className="flex items-center gap-2">
      {showToggle(isAdmin, designation) && (
        <div role="group" aria-label="Audience view" className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
          <button
            type="button"
            aria-pressed={view === 'manager'}
            onClick={() => setView('manager')}
            className={`px-3 py-1.5 text-sm rounded ${view === 'manager' ? 'bg-[var(--interactive-subtle)] text-[var(--interactive-primary)]' : 'text-content-secondary'}`}
          >CAM view</button>
          <button
            type="button"
            aria-pressed={view === 'board'}
            onClick={() => setView('board')}
            className={`px-3 py-1.5 text-sm rounded ${view === 'board' ? 'bg-[var(--interactive-subtle)] text-[var(--interactive-primary)]' : 'text-content-secondary'}`}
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Compliance"
        description="Records and statutory requirements"
        // While the first run lists each record with its own action, the header's
        // "Upload record" (which acts on an auto-selected record) steps aside.
        actions={firstRun ? undefined : actions}
      />

      {belowPostingThreshold && (
        <AlertBanner
          status="info"
          variant="subtle"
          title="Website posting is recommended for this association, not required"
          description={`Florida's website-posting rule (${belowPostingThreshold.statute}) applies to associations with ${belowPostingThreshold.minUnits} or more ${belowPostingThreshold.unitNoun}; this one has ${belowPostingThreshold.unitCount}. These items carry no posting deadline and can't become overdue. Official records must still be kept.`}
        />
      )}

      {/* The alarm is for real urgency: something overdue or due within 7 days
          (audit F-6). A board-action record alone is listed, not alarmed. */}
      {!belowPostingThreshold && !firstRun && (summary.overdueCount > 0 || summary.postingWindowsDueSoonCount > 0) && (
        <section
          aria-labelledby="compliance-banner-title"
          className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border-l-4 border-[var(--status-warning)] bg-[var(--status-warning-bg)] px-4 py-3"
        >
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-warning)] text-white text-xs font-bold">!</span>
            <div>
              <div id="compliance-banner-title" className="font-semibold text-[var(--status-warning)]">Requirements are now in effect</div>
              <div className="text-sm text-content-secondary">Tracking is active for required records, posting windows, and board approvals.</div>
            </div>
          </div>
          <span className="rounded-full bg-[var(--status-warning)] px-3 py-1 text-xs font-semibold text-white">
            {view === 'board'
              ? `${summary.needsBoardActionCount} need board action`
              : `${summary.overdueCount + summary.postingWindowsDueSoonCount} need attention`}
          </span>
        </section>
      )}

      {isLoading ? (
        <div
          role="status"
          aria-label="Loading compliance dashboard"
          className="flex flex-col gap-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[104px] rounded-[var(--radius-md)]" />
            ))}
          </div>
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
          <section aria-label="Compliance summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Readiness" value={`${summary.readiness.percentage}%`} meta={`${summary.readiness.satisfied} of ${summary.readiness.applicableTotal} items satisfied`} />
            <KpiCard label="Posting windows" value={summary.postingWindowsDueSoonCount} meta="Due inside 7 days" />
            <KpiCard label="Overdue" value={summary.overdueCount} meta="Past deadline" tone={summary.overdueCount > 0 ? 'alert' : 'default'} />
            <KpiCard label="Needs board action" value={summary.needsBoardActionCount} meta="Approvals and reviews pending" />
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
              />
              <ComplianceDetailPanel
                item={selectedItem}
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
    </div>
  );
}

function KpiCard({
  label, value, meta, tone = 'default',
}: { label: string; value: string | number; meta: string; tone?: 'default' | 'alert' }) {
  return (
    <article className="rounded-[var(--radius-md)] border border-edge-subtle bg-surface-card p-5">
      <div className="text-xs font-semibold uppercase tracking-wider text-content-tertiary">{label}</div>
      <div className={`mt-2 text-3xl font-bold tabular-nums ${tone === 'alert' ? 'text-[var(--status-danger)]' : 'text-content'}`}>{value}</div>
      <div className="mt-1 text-sm text-content-secondary">{meta}</div>
    </article>
  );
}

export default ComplianceCommandCenter;
