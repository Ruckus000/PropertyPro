'use client';

/**
 * The Documents screen.
 *
 * A document is evidence for a statutory requirement, so this is not a list of
 * files — it is the record set, and some records have no file yet. Gaps sit in
 * the same table as documents; the derived reading behind every row lives in
 * `lib/documents/document-state.ts`.
 *
 * ## Rewritten in place, deliberately
 *
 * `scripts/verify-page-header-usage.ts` hard-codes this exact path in
 * `PAGE_SHELL_COMPONENTS` and exits **2** ("could not check") when a listed file
 * is missing — which reads as broken tooling rather than a failed guard. So the
 * screen is rewritten here rather than renamed to `documents-page-shell.tsx`.
 *
 * ## Why documents are fetched unfiltered
 *
 * The category filter is applied client-side. Fetching per category would make
 * the coverage facts describe the filtered slice rather than the community, and
 * would refetch on every pill. One fetch, filtered locally — which also means
 * `prefetchDocuments` (which warms the all-categories key) now warms the key
 * this screen actually reads.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { failureMessage } from '@/lib/api/failure-message';
import { toast } from 'sonner';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { FilePlus2, FileText, PenTool } from 'lucide-react';
import { type CommunityRole, type CommunityType } from '@propertypro/shared';
import { DocumentsScene } from '@propertypro/ui';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionToolbar } from '@propertypro/ui/components/shared/section';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';
import { getTemplateDocumentCategory } from '@/components/compliance/compliance-visibility';
import { ContinueSetupBar, useSetupDismissed } from '@/components/shared/setup-guide/continue-setup-bar';
import { checkPermissionV2 } from '@/lib/db/access-control';
import { AlertBanner } from '@/components/shared/alert-banner';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QuickFilterTabs } from '@/components/shared/quick-filter-tabs';
import { Button } from '@/components/ui/button';
import { useUrlView } from '@/hooks/use-url-view';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useComplianceChecklist } from '@/hooks/use-compliance-checklist';
import { useDocumentCategories } from '@/hooks/use-document-categories';
import {
  useDeletedDocuments,
  useDocumentFileInvalidator,
  fetchAccessibleDocument,
  useDocuments,
  useDocumentsInvalidator,
  useRestoreDocument,
  useSetDocumentPublicAccess,
} from '@/hooks/use-documents';
import type { ReplaceFileResult } from '@/hooks/use-document-upload';
import type { QueueOutcome } from '@/hooks/use-document-upload-queue';
import {
  boardColumns,
  coerceDocumentsView,
  coverageFacts,
  filterRows,
  mergeDocumentsAndGaps,
  isDraft,
  timelineRows,
  unlinkedDocuments,
  type ChecklistRow,
  type DocumentQuickFilter,
  type DocumentRow,
} from '@/lib/documents/document-state';
import { buildStarterSet, buildStatutorySteps, statutoryProgress } from '@/lib/documents/setup-model';
import { DocumentCategoryFilter } from './document-category-filter';
import { DocumentInspector } from './document-inspector';
import { DocumentSearch } from './document-search';
import { DocumentsTable } from './documents-table';
import { ResidentDocumentsWaiting } from './documents-waiting';
import { PublishDocumentDialog } from './publish-document-dialog';

/**
 * ## What is code-split here, and what deliberately is not
 *
 * This route measured 757.6 KiB against a 700 KiB hard budget — the largest in
 * the app. The two views below are rendered behind a condition, so a PM who
 * opens the screen and reads the list pays for neither.
 *
 * Three things that LOOK like candidates are not, and each is worth stating so
 * nobody re-tries them: `DocumentInspector`, `PublishDocumentDialog` and
 * `DocumentViewerModal` are all mounted UNCONDITIONALLY and told what to do
 * through a prop (`document={selectedDocument}`, `open={…}`). `dynamic()` fetches
 * when a component renders, so wrapping any of them loads the chunk on mount and
 * buys nothing. The inspector's real weight is deferred one level down instead —
 * see `PdfViewer` in `./document-viewer` and `DocumentVersionHistory` in
 * `./document-inspector`, both of which ARE behind conditions.
 *
 * `DocumentsTable` stays static for the opposite reason: it is the default view
 * (`coerceDocumentsView` returns `'list'` for anything it does not recognise), so
 * deferring it would blank the primary content on every load. That is the trade
 * `public-site/blocks/view-registry.ts` rejects in its header for the editor
 * canvas, and it applies here for the same reason.
 */

// Pulls the Radix select stack via `@/components/ui/select`. Shown only after
// the PM presses Upload, which is already a deliberate act with a wait.
const DocumentUploadQueue = dynamic(
  () => import('./document-upload-queue').then((m) => m.DocumentUploadQueue),
  {
    loading: () => <div className="min-h-40 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
  },
);

// The two non-default readings. Switching views already implies a beat, and the
// placeholder reserves height so the switch does not jump the page.
const DocumentsBoard = dynamic(() => import('./documents-board').then((m) => m.DocumentsBoard), {
  loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
});

// The setup guide renders only on an empty library or from "Continue setup",
// and pulls the compliance upload modal and the not-applicable dialog with it.
const DocumentsSetup = dynamic(() => import('./documents-setup').then((m) => m.DocumentsSetup), {
  loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
});

const DocumentsTimeline = dynamic(
  () => import('./documents-timeline').then((m) => m.DocumentsTimeline),
  {
    loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
  },
);

// The List / Board / Timeline switcher as underline tabs, the same look as the
// Community Board's. They stay Radix tabs (role="tab", aria-selected, arrow
// keys) rather than links: the view lives in the URL through `useUrlView`, not
// in a route. TabsList and TabsTrigger carry a pill look by default; these
// classes override it (tailwind-merge drops the defaults in the same variant).
const VIEW_TABS_LIST =
  'h-auto w-full justify-start gap-1 rounded-none border-b border-edge-strong bg-transparent p-0 text-content-tertiary';
const VIEW_TAB =
  'rounded-none border-b-2 border-transparent px-3 py-2 hover:text-content data-[state=active]:border-content data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-content data-[state=active]:shadow-none';

interface DocumentLibraryProps {
  communityId: number;
  communityType: CommunityType;
  userRole: CommunityRole;
  isUnitOwner?: boolean;
  /** Effective community feature — hide E‑Sign when the plan/type does not include it. */
  hasEsign: boolean;
  /** Condo/HOA only. Apartments have no checklist at all. */
  hasCompliance: boolean;
  /** `compliance:read` — an owner and a manager have it; a TENANT does not. */
  canReadCompliance: boolean;
  /** Pre-populate search from command palette "View all" link */
  initialSearchQuery?: string;
}

export function DocumentLibrary({
  communityId,
  communityType,
  userRole,
  isUnitOwner,
  hasEsign,
  hasCompliance,
  canReadCompliance,
  initialSearchQuery,
}: DocumentLibraryProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [uploadCategoryId, setUploadCategoryId] = useState<number | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<DocumentRow | null>(null);
  const [quickFilter, setQuickFilter] = useState<DocumentQuickFilter>('all');
  const [showUpload, setShowUpload] = useState(false);
  const [searchMode, setSearchMode] = useState(!!initialSearchQuery);
  const [linkedDocumentMissing, setLinkedDocumentMissing] = useState(false);
  const [publishTarget, setPublishTarget] = useState<{
    document: DocumentRow;
    publishing: boolean;
  } | null>(null);
  const { view: urlView, setView } = useUrlView('view', coerceDocumentsView);

  const canUpload = checkPermissionV2(userRole, communityType, 'documents', 'write', {
    isUnitOwner,
  });

  // Both gates must hold, or the request 403s and the screen breaks.
  const showStatutory = hasCompliance && canReadCompliance;
  // The timeline reads only statutory records: with none to show it is hidden
  // (spec rule 5), and a URL naming it falls back to the list.
  const view = urlView === 'timeline' && !showStatutory ? 'list' : urlView;

  const documentsQuery = useDocuments({ communityId });
  const checklistQuery = useComplianceChecklist(communityId, { enabled: showStatutory });
  const { categories, isLoading: categoriesLoading } = useDocumentCategories(communityId);
  // Only the board asks for deleted rows, and only management may see them.
  const deletedQuery = useDeletedDocuments({
    communityId,
    enabled: view === 'board' && canUpload,
  });
  const publicAccessMutation = useSetDocumentPublicAccess(communityId);
  const restoreMutation = useRestoreDocument(communityId);
  const invalidateDocuments = useDocumentsInvalidator(communityId);
  const invalidateDocumentFile = useDocumentFileInvalidator(communityId);

  const documents = useMemo<DocumentRow[]>(() => documentsQuery.data ?? [], [documentsQuery.data]);
  const checklist = useMemo<ChecklistRow[]>(
    () => (showStatutory ? ((checklistQuery.data as ChecklistRow[] | undefined) ?? []) : []),
    [checklistQuery.data, showStatutory],
  );

  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );

  const rows = useMemo(
    () => filterRows(mergeDocumentsAndGaps(documents, checklist), {
      categoryId: selectedCategoryId,
      quickFilter,
    }),
    [checklist, documents, quickFilter, selectedCategoryId],
  );

  const deletedDocuments = useMemo<DocumentRow[]>(
    () => deletedQuery.data ?? [],
    [deletedQuery.data],
  );

  const columns = useMemo(
    () => boardColumns(rows, deletedDocuments),
    [deletedDocuments, rows],
  );

  const now = useMemo(() => new Date(), []);
  const timeline = useMemo(
    () => timelineRows(documents, checklist, now),
    [checklist, documents, now],
  );

  const selectedIsDeleted = useMemo(
    () => (selectedDocument ? deletedDocuments.some((d) => d.id === selectedDocument.id) : false),
    [deletedDocuments, selectedDocument],
  );

  const facts = useMemo(() => coverageFacts(documents, checklist), [checklist, documents]);
  const unlinkedCount = useMemo(
    () => unlinkedDocuments(documents, checklist).length,
    [checklist, documents],
  );
  const draftCount = useMemo(() => documents.filter(isDraft).length, [documents]);

  // ── Empty states (docs/design-system/patterns/empty-states.md §2) ──
  // Setup: a manager with nothing yet. Partial: started, not finished.
  // Waiting: a resident with nothing to open yet.
  const errorMessage =
    documentsQuery.error instanceof Error ? documentsQuery.error.message : null;
  const checklistItems = useMemo<ChecklistItemData[]>(
    () => (showStatutory ? ((checklistQuery.data as ChecklistItemData[] | undefined) ?? []) : []),
    [checklistQuery.data, showStatutory],
  );
  const documentCountByCategory = useMemo(() => {
    const counts = new Map<number, number>();
    // Drafts are not posted, so a folder holding only a draft is still empty for tenants.
    for (const d of documents) {
      if (d.categoryId != null && !isDraft(d)) counts.set(d.categoryId, (counts.get(d.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [documents]);
  const documentTitleById = useMemo(() => new Map(documents.map((d) => [d.id, d.title])), [documents]);
  const statutorySetup = showStatutory && checklistQuery.isSuccess && checklistItems.length > 0;
  const apartmentSetup = communityType === 'apartment' && categories.length > 0;
  const setupSupported = canUpload && (statutorySetup || apartmentSetup);
  const setupProgress = useMemo(() => {
    if (!setupSupported) return null;
    if (statutorySetup) {
      const p = statutoryProgress(
        buildStatutorySteps(checklistItems, (i) => getTemplateDocumentCategory(i.templateKey, i.category)),
      );
      return { done: p.posted, total: p.required, label: 'required posted', next: p.next?.title, complete: p.complete };
    }
    const { residentFacing } = buildStarterSet(categories, communityType);
    const open = residentFacing.filter((c) => !documentCountByCategory.get(c.id));
    return {
      done: residentFacing.length - open.length,
      total: residentFacing.length,
      label: 'resident essentials',
      next: open[0]?.name,
      complete: open.length === 0,
    };
  }, [categories, checklistItems, communityType, documentCountByCategory, setupSupported, statutorySetup]);
  const setupDismissal = useSetupDismissed('documents', communityId);
  const [setupOpen, setSetupOpen] = useState(false);
  // Lives on the page, not in the guide: the first upload ends the empty state
  // and unmounts the guide, and its announcement must still be read out.
  const [announcement, setAnnouncement] = useState('');
  // Settled = nothing still loading that decides which state this is.
  const settled =
    documentsQuery.isSuccess &&
    !documentsQuery.isPlaceholderData &&
    !(showStatutory && checklistQuery.isLoading) &&
    !categoriesLoading;
  const isEmpty = settled && documents.length === 0 && !errorMessage;
  const inSetup = isEmpty && setupSupported;
  const showWaiting = isEmpty && !canUpload;
  // A failed first load knows nothing about any record. Drawing the library would
  // list every requirement as "Missing", so the error banner stands alone.
  const loadFailed = documentsQuery.isError && documents.length === 0;
  const hideLibrary = inSetup || showWaiting || loadFailed;
  const setupIncomplete = !!setupProgress && !setupProgress.complete && documents.length > 0;
  const showContinueBar = setupIncomplete && !setupOpen && !setupDismissal.dismissed;
  const filtersActive = selectedCategoryId !== null || quickFilter !== 'all';
  // The list can arrive (prefetched on hover) before the checklist or folders
  // that decide whether this is setup: until then, an empty list is "still
  // loading", never the plain empty state and never the full toolbar.
  const maybeEmpty = documents.length === 0 && !settled && !loadFailed;
  const hideChrome = hideLibrary || maybeEmpty;

  // The selection is a snapshot taken on click; a lifecycle change (posted,
  // taken off the site, file replaced) refetches the list but not the
  // snapshot. Read the live row when there is one. Structural sharing keeps
  // the reference stable while nothing changed, so the inspector does not
  // reset on every background refetch.
  const liveSelectedDocument = useMemo(
    () =>
      selectedDocument
        ? documents.find((document) => document.id === selectedDocument.id) ?? selectedDocument
        : null,
    [documents, selectedDocument],
  );

  const selectedRequirement = useMemo(() => {
    if (!selectedDocument) return null;
    return checklist.find((item) => item.documentId === selectedDocument.id) ?? null;
  }, [checklist, selectedDocument]);

  const selectedState = useMemo(() => {
    if (!liveSelectedDocument) return null;
    const row = mergeDocumentsAndGaps([liveSelectedDocument], checklist).find(
      (candidate) => candidate.kind === 'document',
    );
    return row?.kind === 'document' ? row.state : null;
  }, [checklist, liveSelectedDocument]);

  const openUploadPanel = useCallback(() => {
    setUploadCategoryId(selectedCategoryId);
    setShowUpload(true);
  }, [selectedCategoryId]);

  // Any send that changed the library — including a partial one. Replaced
  // files keep their ids, so their cached signed URLs go too.
  const handleUploadsChanged = useCallback(
    (outcome: QueueOutcome) => {
      invalidateDocuments();
      outcome.documentIds.forEach((id) => invalidateDocumentFile(id));
    },
    [invalidateDocuments, invalidateDocumentFile],
  );

  // The document keeps its id, so a selected snapshot of it would go on showing
  // the old file's name and size; patch it rather than close the panel.
  const handleFileReplaced = useCallback(
    (result: ReplaceFileResult) => {
      invalidateDocumentFile(result.id);
      setSelectedDocument((current) =>
        current?.id === result.id
          ? { ...current, fileName: result.fileName, fileSize: result.fileSize, mimeType: result.mimeType }
          : current,
      );
    },
    [invalidateDocumentFile],
  );

  const handleDeleted = useCallback((doc: DocumentRow) => {
    setSelectedDocument((current) => (current?.id === doc.id ? null : current));
  }, []);

  // `?doc=<id>` (set by the `/documents/<id>` redirect) opens that document
  // once the list has loaded. It is matched against the list rather than
  // fetched on its own: the list is already the caller's access-filtered view
  // (category access, drafts), so a document this viewer may not open cannot
  // be selected through the URL either.
  //
  // Read from the URL, not a prop: a link followed while this screen is
  // already mounted soft-navigates and keeps the component, so a value taken
  // once at mount would never see it. And `doc` is removed once acted on, so
  // the next link — even to the same document — is a URL change again.
  //
  // The list walk stops at 2,000 rows, so a document it did not reach is
  // asked for once by id — through the same access filter — before the
  // warning is shown. `doc` is only removed once that answer is in: removing
  // it re-runs this effect, whose cleanup would abort the request.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawLinkedDocumentId = Number(searchParams.get('doc'));
  const linkedDocumentId =
    Number.isInteger(rawLinkedDocumentId) && rawLinkedDocumentId > 0 ? rawLinkedDocumentId : null;
  const documentsLoaded = documentsQuery.isSuccess && !documentsQuery.isPlaceholderData;
  // A document opened by link (a search result, a notification) may render
  // far below where the reader is looking — search results sit above the
  // library — so the viewer is brought into view once it has rendered.
  const viewerRef = useRef<HTMLDivElement>(null);
  const [revealLinkedDocument, setRevealLinkedDocument] = useState(false);
  useEffect(() => {
    if (!revealLinkedDocument || !selectedDocument) return;
    setRevealLinkedDocument(false);
    viewerRef.current?.scrollIntoView({ block: 'start' });
  }, [revealLinkedDocument, selectedDocument]);
  useEffect(() => {
    if (linkedDocumentId === null || !documentsLoaded) return;

    const settle = (linked: DocumentRow | null) => {
      if (linked) {
        setSelectedDocument(linked);
        setRevealLinkedDocument(true);
        setLinkedDocumentMissing(false);
      } else {
        setLinkedDocumentMissing(true);
      }
      const params = new URLSearchParams(searchParams.toString());
      params.delete('doc');
      const rest = params.toString();
      router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
    };

    const inList = documents.find((document) => document.id === linkedDocumentId);
    if (inList) {
      settle(inList);
      return;
    }

    const controller = new AbortController();
    fetchAccessibleDocument(communityId, linkedDocumentId, controller.signal)
      .catch(() => null)
      .then((linked) => {
        if (!controller.signal.aborted) settle(linked);
      });
    return () => controller.abort();
  }, [communityId, documents, documentsLoaded, linkedDocumentId, pathname, router, searchParams]);

  return (
    <Tabs value={view} onValueChange={setView}>
      <PageLayout
        template="list"
        records="table"
        header={
          <PageHeader
            title="Documents"
            icon={<FileText />}
            description="The files and records for this association, and who can see them."
            actions={
              <>
                {setupIncomplete && setupDismissal.dismissed && !setupOpen && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setupDismissal.restore();
                      setSetupOpen(true);
                    }}
                  >
                    Setup guide
                  </Button>
                )}
                {!hideChrome && (
                  <Button
                    type="button"
                    variant="outline"
                    aria-expanded={searchMode}
                    onClick={() => setSearchMode(!searchMode)}
                  >
                    {searchMode ? 'Hide Search' : 'Search'}
                  </Button>
                )}
                {canUpload && hasEsign && (
                  <Button asChild variant="outline">
                    <Link href={`/esign?communityId=${communityId}`}>
                      <PenTool aria-hidden="true" />
                      E-Sign
                    </Link>
                  </Button>
                )}
                {canUpload && (
                  <Button asChild variant="outline">
                    <Link href={`/communities/${communityId}/documents/author/new`}>
                      <FilePlus2 aria-hidden="true" />
                      Author Document
                    </Link>
                  </Button>
                )}
                {canUpload && !inSetup && !maybeEmpty && (
                  <Button
                    type="button"
                    // The one filled button on the page; while the panel is open
                    // it becomes the way out, so it steps down to an outline.
                    variant={showUpload ? 'outline' : 'default'}
                    onClick={() => {
                      if (showUpload) {
                        setShowUpload(false);
                        return;
                      }
                      openUploadPanel();
                    }}
                    aria-expanded={showUpload}
                    // The aria-label is load-bearing: it keeps this control's
                    // accessible name distinct from the "Upload Document" SUBMIT
                    // button inside the panel, which the e2e matches exactly.
                    aria-label={showUpload ? 'Close upload panel' : 'Open upload panel'}
                  >
                    {showUpload ? 'Cancel' : 'Upload Document'}
                  </Button>
                )}
              </>
            }
          />
        }
        tabs={
          !hideChrome ? (
            <TabsList aria-label="View" className={VIEW_TABS_LIST}>
              <TabsTrigger value="list" className={VIEW_TAB}>
                List
              </TabsTrigger>
              <TabsTrigger value="board" className={VIEW_TAB}>
                Board
              </TabsTrigger>
              {showStatutory && (
                <TabsTrigger value="timeline" className={VIEW_TAB}>
                  Timeline
                </TabsTrigger>
              )}
            </TabsList>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-5">
          {showUpload && canUpload && (
            <Section className="p-6">
              <DocumentUploadQueue
                communityId={communityId}
                initialCategoryId={uploadCategoryId}
                existingDocuments={documents}
                onChanged={handleUploadsChanged}
                onComplete={() => setShowUpload(false)}
                records={showStatutory ? checklistQuery.data : undefined}
              />
            </Section>
          )}

          {searchMode && (
            <Section className="p-6">
              <DocumentSearch communityId={communityId} initialQuery={initialSearchQuery} />
            </Section>
          )}

          {linkedDocumentMissing && (
            <AlertBanner
              status="warning"
              variant="subtle"
              title="We couldn't open that document."
              description="It may have been removed, or it isn't shared with you. Browse the library below, or ask your manager for a new link."
              dismissible
              onDismiss={() => setLinkedDocumentMissing(false)}
            />
          )}

          {errorMessage && (
            <AlertBanner
              status="danger"
              variant="subtle"
              title="We couldn't load these documents."
              description={errorMessage}
              action={
                <Button size="sm" onClick={() => void documentsQuery.refetch()}>
                  Try again
                </Button>
              }
            />
          )}

          {canUpload && showStatutory && checklistQuery.isError && (
            <AlertBanner
              status="danger"
              variant="subtle"
              title="We couldn't load your record list."
              description="The setup guide and the statutory columns need it. Your documents are not affected."
              action={
                <Button size="sm" onClick={() => void checklistQuery.refetch()}>
                  Try again
                </Button>
              }
            />
          )}

          {showContinueBar && setupProgress && (
            <ContinueSetupBar
              done={setupProgress.done}
              total={setupProgress.total}
              countLabel={setupProgress.label}
              next={setupProgress.next}
              onContinue={() => setSetupOpen(true)}
              onDismiss={setupDismissal.dismiss}
            />
          )}

          {setupSupported && (inSetup || setupOpen) && (
            <DocumentsSetup
              communityId={communityId}
              communityType={communityType}
              checklist={checklistItems}
              categories={categories}
              documentCountByCategory={documentCountByCategory}
              documentTitleById={documentTitleById}
              onOpenUploadPanel={(categoryId) => {
                setUploadCategoryId(categoryId);
                setShowUpload(true);
              }}
              onChanged={invalidateDocuments}
              onAnnounce={setAnnouncement}
              {...(inSetup ? {} : { onClose: () => setSetupOpen(false) })}
            />
          )}

          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>

          {showWaiting && <ResidentDocumentsWaiting communityId={communityId} communityType={communityType} />}

          {!hideLibrary && (
            <Section>
              {showStatutory && (
                <SectionToolbar
                  filters={
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                      <p className="text-sm text-content-secondary">
                        <b className="font-semibold text-content">{facts.total}</b> statutory records
                        {' · '}
                        <b className="font-semibold text-content">{facts.covered}</b> covered
                        {' · '}
                        <b className="font-semibold text-content">{facts.publicCount}</b> on the public site
                      </p>
                      {/* Unlinked and Drafts are the uploader's to-do lists; a viewer who
                          cannot upload keeps the statutory facts above but not these. */}
                      {canUpload && (
                        <QuickFilterTabs
                          tone="ink"
                          active={quickFilter}
                          onChange={(value) => setQuickFilter(value as DocumentQuickFilter)}
                          tabs={[
                            { label: 'All records', value: 'all' },
                            { label: 'Unlinked', value: 'unlinked', count: unlinkedCount },
                            { label: 'Drafts', value: 'drafts', count: draftCount },
                          ]}
                        />
                      )}
                    </div>
                  }
                />
              )}
              <SectionToolbar
                filters={
                  <DocumentCategoryFilter
                    communityId={communityId}
                    selectedCategoryId={selectedCategoryId}
                    onCategoryChange={setSelectedCategoryId}
                  />
                }
              />

              {/* The preview column exists only while a document is open; until then
                  the list takes the full width rather than half a screen of blank pane. */}
              <div
                className={`grid min-h-[500px] ${selectedDocument ? 'xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]' : ''}`}
              >
                <div
                  className={`min-w-0 ${view === 'list' ? '' : 'p-6'} ${selectedDocument ? 'hidden xl:block xl:border-r xl:border-edge' : ''}`}
                >
                  {/* Only the selected panel mounts its view; the others stay as empty
                      hidden panels, so every tab has something to point at. */}
                  <TabsContent value="list" className="mt-0">
                    <DocumentsTable
                      rows={rows}
                      isLoading={documentsQuery.isLoading || maybeEmpty}
                      selectedId={selectedDocument?.id ?? null}
                      showStatutoryColumns={showStatutory}
                    compact={selectedDocument !== null}
                      categoryNameById={categoryNameById}
                      onSelectDocument={setSelectedDocument}
                      {...(documents.length === 0 && settled
                        ? {
                            // Empty with no setup guide to offer (e.g. the record list
                            // failed to load): the plain section-size empty state.
                            emptyMessage: '',
                            emptyAction: (
                              <EmptyState
                                preset={canUpload ? 'no_documents' : 'no_documents_yet'}
                                size="section"
                                illustration={<DocumentsScene size="section" />}
                                {...(canUpload
                                  ? { action: <Button onClick={openUploadPanel}>Upload Document</Button> }
                                  : {})}
                              />
                            ),
                          }
                        : filtersActive
                          ? {
                              emptyMessage:
                                selectedCategoryId !== null
                                  ? `No documents in ${categoryNameById.get(selectedCategoryId) ?? 'this folder'} match these filters.`
                                  : 'No documents match these filters.',
                              emptyAction: (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setSelectedCategoryId(null);
                                    setQuickFilter('all');
                                  }}
                                >
                                  Clear filters
                                </Button>
                              ),
                            }
                          : {})}
                    />
                  </TabsContent>

                  <TabsContent value="board" className="mt-0">
                    <DocumentsBoard
                      columns={columns}
                      selectedId={selectedDocument?.id ?? null}
                      canManage={canUpload}
                      onSelectDocument={setSelectedDocument}
                      onMove={(document, from, to) => {
                        // Nothing commits on a drop: this opens the same review the
                        // inspector's button does. Only the public/private transition
                        // is draggable — deleting is destructive and keeps its own
                        // explicit verb, and restoring is offered in the panel.
                        if (from === 'deleted' || to === 'deleted') return;
                        // Posting a draft asks its own questions in the inspector.
                        if (from === 'draft' || to === 'draft') return;
                        setSelectedDocument(document);
                        setPublishTarget({ document, publishing: to === 'public' });
                      }}
                    />
                  </TabsContent>

                  {showStatutory && (
                    <TabsContent value="timeline" className="mt-0">
                      <DocumentsTimeline
                        rows={timeline}
                        year={now.getUTCFullYear()}
                        currentMonth={now.getUTCMonth()}
                        selectedId={selectedDocument?.id ?? null}
                        onSelectDocument={(documentId) => {
                          const found = documents.find((d) => d.id === documentId);
                          if (found) setSelectedDocument(found);
                        }}
                      />
                    </TabsContent>
                  )}
                </div>

                <div ref={viewerRef} className={`min-w-0 p-6 ${selectedDocument ? '' : 'hidden'}`}>
                  {selectedDocument && (
                    <button
                      type="button"
                      onClick={() => setSelectedDocument(null)}
                      className="mb-3 inline-flex min-h-11 md:min-h-0 items-center gap-1 text-sm text-content-secondary hover:text-content xl:hidden"
                    >
                      Back to list
                    </button>
                  )}
                  <DocumentInspector
                    communityId={communityId}
                    document={liveSelectedDocument}
                    requirement={selectedRequirement}
                    state={selectedState}
                    canManage={canUpload}
                    showStatutory={showStatutory}
                    isDeleted={selectedIsDeleted}
                    onFileReplaced={handleFileReplaced}
                    onRequestPublish={(document, publishing) =>
                      setPublishTarget({ document, publishing })
                    }
                    onRestore={(document) => {
                      restoreMutation.mutate(
                        { id: document.id },
                        {
                          onSuccess: () => {
                            setSelectedDocument(null);
                            toast.success('Document restored.');
                          },
                          onError: (error) => {
                            toast.error(
                              failureMessage(
                                error,
                                "We couldn't restore this document. Please try again.",
                              ),
                            );
                          },
                        },
                      );
                    }}
                    onDeleted={handleDeleted}
                    onClose={() => setSelectedDocument(null)}
                  />
                </div>
              </div>
            </Section>
          )}

          <PublishDocumentDialog
            open={publishTarget !== null}
            publishing={publishTarget?.publishing ?? true}
            documentTitle={publishTarget?.document.title ?? ''}
            categoryName={
              publishTarget?.document.categoryId != null
                ? categoryNameById.get(publishTarget.document.categoryId) ?? null
                : null
            }
            requirementTitle={
              publishTarget
                ? checklist.find((c) => c.documentId === publishTarget.document.id)?.title ?? null
                : null
            }
            isPending={publicAccessMutation.isPending}
            errorMessage={
              publicAccessMutation.error instanceof Error ? publicAccessMutation.error.message : null
            }
            onCancel={() => {
              setPublishTarget(null);
              publicAccessMutation.reset();
            }}
            onConfirm={(redactionAttested) => {
              if (!publishTarget) return;
              publicAccessMutation.mutate(
                {
                  id: publishTarget.document.id,
                  publicAccess: publishTarget.publishing,
                  ...(redactionAttested === undefined ? {} : { redactionAttested }),
                },
                {
                  onSuccess: () => {
                    toast.success(
                      publishTarget.publishing
                        ? 'Now on the public site.'
                        : 'Removed from the public site.',
                    );
                    setPublishTarget(null);
                  },
                },
              );
            }}
          />
        </div>
      </PageLayout>
    </Tabs>
  );
}
