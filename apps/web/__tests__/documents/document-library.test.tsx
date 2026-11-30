/**
 * The Documents screen.
 *
 * Two things are worth holding still here. The version→viewer hand-off, which
 * moved into `DocumentInspector` when the row-level verbs did; and the
 * statutory gate, which is not defensive coding — `GET /api/v1/compliance`
 * requires `compliance:read` (a TENANT has documents:read but NOT that) and
 * throws Forbidden for a community without `hasCompliance` (every apartment).
 * Firing it anyway 403s the screen for those viewers.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// jsdom has no scrollIntoView; a linked document scrolls its inspector into view.
Element.prototype.scrollIntoView = () => {};

const { useComplianceChecklistMock, useDocumentsMock, fetchAccessibleDocumentMock, categoriesMock } = vi.hoisted(() => ({
  categoriesMock: { current: [] as Array<{ id: number; name: string; slug: string; description: string | null }> },
  fetchAccessibleDocumentMock: vi.fn(async (): Promise<unknown> => null),
  useComplianceChecklistMock: vi.fn(() => ({ data: [], isLoading: false, error: null })),
  useDocumentsMock: vi.fn((): Record<string, unknown> => ({
    data: [],
    isLoading: false,
    error: null,
    refetch: () => undefined,
  })),
}));

let searchParams = new URLSearchParams();
const routerReplace = vi.fn();
// Stable across renders, as Next's router is.
const router = { replace: routerReplace, push: vi.fn() };

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/communities/9/documents',
  useSearchParams: () => searchParams,
}));

vi.mock('@/hooks/use-compliance-checklist', () => ({
  COMPLIANCE_QUERY_KEY: 'compliance-checklist',
  useComplianceChecklist: useComplianceChecklistMock,
}));

vi.mock('@/hooks/use-document-categories', () => ({
  useDocumentCategories: () => ({ categories: categoriesMock.current, isLoading: false, error: null }),
}));

vi.mock('@/hooks/use-documents', () => ({
  useDocuments: useDocumentsMock,
  fetchAccessibleDocument: fetchAccessibleDocumentMock,
  useDeletedDocuments: () => ({ data: [], isLoading: false, error: null }),
  useRestoreDocument: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useDocumentsInvalidator: () => vi.fn(),
  useDocumentFileInvalidator: () => vi.fn(),
  useSetDocumentPosted: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
  useDeleteDocument: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
  useSetDocumentPublicAccess: () => ({
    mutate: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    error: null,
  }),
  useDocumentDownloadUrl: () => ({ data: null, isLoading: false }),
}));

vi.mock('../../src/components/documents/document-upload-queue', () => ({
  DocumentUploadQueue: () => <div>upload queue</div>,
}));

vi.mock('../../src/components/documents/document-category-filter', () => ({
  DocumentCategoryFilter: () => <div>category filter</div>,
}));

vi.mock('../../src/components/documents/document-search', () => ({
  DocumentSearch: () => <div>document search</div>,
}));

vi.mock('../../src/components/documents/documents-table', () => ({
  DocumentsTable: ({
    showStatutoryColumns,
    onSelectDocument,
    emptyMessage,
    emptyAction,
  }: {
    showStatutoryColumns: boolean;
    emptyMessage?: string;
    emptyAction?: React.ReactNode;
    onSelectDocument?: (document: {
      id: number;
      title: string;
      description: null;
      fileName: string;
      fileSize: number;
      mimeType: string;
      categoryId: number | null;
      createdAt: string;
      uploadedBy: null;
    }) => void;
  }) => (
    <div>
      <div data-testid="statutory-columns">{String(showStatutoryColumns)}</div>
      <p data-testid="table-empty-message">{emptyMessage ?? ''}</p>
      {emptyAction}
      <button
        type="button"
        onClick={() =>
          onSelectDocument?.({
            id: 1,
            title: 'Board Packet',
            description: null,
            fileName: 'board.pdf',
            fileSize: 1024,
            mimeType: 'application/pdf',
            categoryId: 1,
            createdAt: '2026-03-25T12:00:00.000Z',
            uploadedBy: null,
          })
        }
      >
        Select Document
      </button>
    </div>
  ),
}));

vi.mock('../../src/components/documents/documents-board', () => ({
  DocumentsBoard: () => <div>board view</div>,
}));

vi.mock('../../src/components/documents/documents-timeline', () => ({
  DocumentsTimeline: () => <div>timeline view</div>,
}));

vi.mock('../../src/components/documents/document-viewer', () => ({
  DocumentViewer: ({
    document,
    onViewVersions,
  }: {
    document: { title: string; mimeType: string } | null;
    onViewVersions?: (document: { title: string; mimeType: string }) => void;
  }) => (
    <div>
      <div data-testid="viewer-mime">{document?.mimeType ?? 'none'}</div>
      {document && onViewVersions && (
        <button type="button" onClick={() => onViewVersions(document)}>
          View Versions
        </button>
      )}
    </div>
  ),
}));

vi.mock('../../src/components/documents/document-version-history', () => ({
  DocumentVersionHistory: ({
    onSelectVersion,
  }: {
    onSelectVersion?: (version: {
      id: number;
      fileName: string;
      fileSize: number;
      mimeType: string;
      createdAt: string;
    }) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onSelectVersion?.({
          id: 2,
          fileName: 'board.png',
          fileSize: 2048,
          mimeType: 'image/png',
          createdAt: '2026-03-26T12:00:00.000Z',
        })
      }
    >
      Select PNG Version
    </button>
  ),
}));

import { DocumentLibrary } from '../../src/components/documents/document-library';

function renderLibrary(props: Partial<React.ComponentProps<typeof DocumentLibrary>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DocumentLibrary
        communityId={9}
        communityType="condo_718"
        userRole="property_manager"
        hasEsign
        hasCompliance
        canReadCompliance
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe('DocumentLibrary', () => {
  it('updates mimeType when selecting a document version', async () => {
    renderLibrary();

    // `DocumentViewer` is still statically imported — it doubles as the
    // inspector's empty state — so these two are synchronous. Only the version
    // chain below is code-split.
    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');

    fireEvent.click(screen.getByRole('button', { name: 'Select Document' }));
    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('application/pdf');

    fireEvent.click(screen.getByRole('button', { name: 'View Versions' }));
    // `DocumentVersionHistory` is `next/dynamic`, so it resolves a tick later.
    fireEvent.click(await screen.findByRole('button', { name: 'Select PNG Version' }));

    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('image/png');
  });

  it('gives the list the full width until a document is opened', () => {
    renderLibrary();
    // The inspector's column: the nearest p-6 column around the viewer.
    const column = () => screen.getByTestId('viewer-mime').closest('.min-w-0.p-6')!;
    const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);

    // Hidden at every width: `xl:block` is what used to show an empty pane.
    expect(tokens(column())).toContain('hidden');
    expect(tokens(column()).filter((t) => /^\w+:block$/.test(t))).toEqual([]);
    expect(tokens(column().parentElement!).join(' ')).not.toMatch(/xl:grid-cols-/);

    fireEvent.click(screen.getByRole('button', { name: 'Select Document' }));
    expect(tokens(column())).not.toContain('hidden');
    expect(tokens(column().parentElement!).join(' ')).toMatch(/xl:grid-cols-/);
  });

  it('shows the statutory reading to a viewer who can read compliance', () => {
    renderLibrary();

    expect(screen.getByText(/statutory records/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /All records/i })).toBeDefined();
    expect(screen.getByTestId('statutory-columns')).toHaveTextContent('true');
  });

  it('a failed first load shows the error alone: no skeleton, no records called Missing', () => {
    const before = useDocumentsMock.getMockImplementation()!;
    useDocumentsMock.mockImplementation(() => ({
      data: undefined,
      isLoading: false,
      isSuccess: false,
      isError: true,
      error: new Error('boom'),
      refetch: () => undefined,
    }));
    renderLibrary();
    useDocumentsMock.mockImplementation(before);

    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load these documents.");
    expect(screen.queryByTestId('statutory-columns')).toBeNull();
    expect(screen.queryByText(/statutory records/i)).toBeNull();
    // "Still loading" hides Upload; a load that failed is not still loading.
    expect(screen.getByRole('button', { name: 'Open upload panel' })).toBeDefined();
  });

  it('gives an uploader the Unlinked and Drafts tabs', () => {
    renderLibrary();

    expect(screen.getByRole('button', { name: /Unlinked/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Drafts/ })).toBeDefined();
  });

  it('keeps the statutory facts for an owner but not the uploader-only tabs', () => {
    renderLibrary({ userRole: 'resident', isUnitOwner: true, canReadCompliance: true });

    expect(screen.getByText(/statutory records/i)).toBeDefined();
    expect(screen.getByTestId('statutory-columns')).toHaveTextContent('true');
    expect(screen.queryByRole('button', { name: /Unlinked/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Drafts/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /All records/i })).toBeNull();
  });

  it('never asks for the checklist a tenant is not permitted to read', () => {
    // A tenant has documents:read but compliance:read is FALSE. The request
    // would 403, so it must not be made at all.
    useComplianceChecklistMock.mockClear();
    renderLibrary({ userRole: 'resident', isUnitOwner: false, canReadCompliance: false });

    expect(screen.queryByText(/statutory records/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /All records/i })).toBeNull();
    expect(screen.getByTestId('statutory-columns')).toHaveTextContent('false');
    expect(useComplianceChecklistMock).toHaveBeenCalledWith(9, { enabled: false });
  });

  it('never asks for the checklist an apartment community does not have', () => {
    useComplianceChecklistMock.mockClear();
    renderLibrary({ communityType: 'apartment', hasCompliance: false });

    expect(screen.queryByText(/statutory records/i)).toBeNull();
    expect(useComplianceChecklistMock).toHaveBeenCalledWith(9, { enabled: false });
  });
});

// Tab switches write the URL with history.replaceState, which Next syncs into
// useSearchParams without a server render. Asserting router.replace is NOT
// called is the point: that call re-rendered the force-dynamic page.
const historyReplace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});

describe('the view switcher', () => {
  beforeEach(() => {
    // A loaded library: while the list may still be empty the views are hidden.
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    searchParams = new URLSearchParams();
    routerReplace.mockClear();
    historyReplace.mockClear();
  });

  it('offers exactly the three readings', () => {
    renderLibrary();
    expect(screen.getByRole('tab', { name: 'List' })).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Board' })).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Timeline' })).toBeDefined();
  });

  it('opens on List, and treats anything unknown as List', () => {
    const { unmount } = renderLibrary();
    expect(screen.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
    unmount();

    searchParams = new URLSearchParams('view=zzz');
    renderLibrary();
    expect(screen.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
  });

  // Board and timeline are `next/dynamic`, so each resolves a tick after mount.
  // The negative assertion still means what it did: it runs only once the OTHER
  // view has actually rendered, so "not present" is a real absence rather than a
  // chunk that simply had not resolved yet.
  it('mounts only the view the URL names', async () => {
    searchParams = new URLSearchParams('view=board');
    const { unmount } = renderLibrary();
    expect(await screen.findByText('board view')).toBeDefined();
    expect(screen.queryByText('timeline view')).toBeNull();
    unmount();

    searchParams = new URLSearchParams('view=timeline');
    renderLibrary();
    expect(await screen.findByText('timeline view')).toBeDefined();
    expect(screen.queryByText('board view')).toBeNull();
  });

  it('writes the view with replace, keeping the other params', async () => {
    // `push` would make Back walk every view the user glanced at instead of
    // leaving the page. Radix activates a tab on mousedown/focus, not on a bare
    // click event, so this needs the full pointer sequence userEvent sends.
    const user = userEvent.setup();
    searchParams = new URLSearchParams('q=budget');
    renderLibrary();

    await user.click(screen.getByRole('tab', { name: 'Board' }));

    expect(historyReplace).toHaveBeenCalled();
    const url = historyReplace.mock.calls.at(-1)![2] as string;
    expect(url).toContain('view=board');
    expect(url).toContain('q=budget');
    expect(routerReplace).not.toHaveBeenCalled();
  });
});

describe('opening a linked document (?doc=)', () => {
  // `/documents/<id>` redirects here with `?doc=<id>`. The list is the caller's
  // access-filtered view, so matching against it is the access check.
  const linked = {
    id: 77,
    title: 'Insurance Policy',
    description: null,
    fileName: 'policy.txt',
    fileSize: 10,
    mimeType: 'text/plain',
    categoryId: 1,
    createdAt: '2026-03-25T12:00:00.000Z',
    uploadedBy: null,
  };
  const MISSING = "We couldn't open that document.";

  function listReturns(data: unknown[], loaded = true) {
    useDocumentsMock.mockReturnValue({
      data: loaded ? data : undefined,
      isLoading: !loaded,
      isSuccess: loaded,
      isPlaceholderData: false,
      error: null,
      refetch: () => undefined,
    });
  }

  function libraryTree() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return (
      <QueryClientProvider client={qc}>
        <DocumentLibrary
          communityId={9}
          communityType="condo_718"
          userRole="property_manager"
          hasEsign
          hasCompliance
          canReadCompliance
        />
      </QueryClientProvider>
    );
  }

  beforeEach(() => {
    searchParams = new URLSearchParams();
    routerReplace.mockClear();
    useDocumentsMock.mockReset();
    fetchAccessibleDocumentMock.mockReset();
    fetchAccessibleDocumentMock.mockResolvedValue(null);
  });

  it('opens the linked document in the inspector once the list loads', () => {
    listReturns([linked]);
    searchParams = new URLSearchParams('doc=77');
    renderLibrary();

    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('text/plain');
    expect(screen.queryByText(MISSING)).toBeNull();
    // Found in the list: no extra request.
    expect(fetchAccessibleDocumentMock).not.toHaveBeenCalled();
  });

  it('asks for a document the capped list walk did not reach, and opens it', async () => {
    // The walk stops at 2,000 rows; an older document is still the caller's.
    listReturns([{ ...linked, id: 78 }]);
    fetchAccessibleDocumentMock.mockResolvedValue(linked);
    searchParams = new URLSearchParams('view=list&doc=77');
    renderLibrary();

    await waitFor(() => expect(screen.getByTestId('viewer-mime')).toHaveTextContent('text/plain'));
    expect(fetchAccessibleDocumentMock).toHaveBeenCalledWith(9, 77, expect.any(AbortSignal));
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(routerReplace).toHaveBeenCalledWith('/communities/9/documents?view=list', { scroll: false });
  });

  it('opens a link followed while the screen is already mounted', () => {
    // ⌘K or the notification bell, used from this very screen: the redirect
    // soft-navigates to the same page, so the component is kept and only the
    // URL changes. Reading `doc` once at mount would miss it.
    listReturns([linked]);
    const { rerender } = render(libraryTree());
    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');

    searchParams = new URLSearchParams('doc=77');
    rerender(libraryTree());

    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('text/plain');
  });

  it('takes `doc` back out of the URL, keeping the other params', () => {
    // Otherwise a second link to the same document would not change the URL,
    // and nothing would open.
    listReturns([linked]);
    searchParams = new URLSearchParams('view=board&doc=77');
    renderLibrary();

    expect(routerReplace).toHaveBeenCalledWith('/communities/9/documents?view=board', {
      scroll: false,
    });
  });

  it('says so, and opens nothing, when the viewer cannot see the document', async () => {
    // A resident's list omits drafts and restricted categories; a deleted
    // document is absent for everyone. All three look the same from here.
    // Not in the list, and the by-id request (same access filter) finds
    // nothing either — or fails; both end in the warning.
    listReturns([{ ...linked, id: 78 }]);
    searchParams = new URLSearchParams('doc=77');
    renderLibrary();

    expect(await screen.findByText(MISSING)).toBeDefined();
    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');
    expect(fetchAccessibleDocumentMock).toHaveBeenCalledWith(9, 77, expect.any(AbortSignal));
    expect(routerReplace).toHaveBeenCalledWith('/communities/9/documents', { scroll: false });
  });

  it('shows the warning when the by-id request fails', async () => {
    listReturns([]);
    fetchAccessibleDocumentMock.mockRejectedValue(new Error('network'));
    searchParams = new URLSearchParams('doc=77');
    renderLibrary();

    expect(await screen.findByText(MISSING)).toBeDefined();
    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');
  });

  it('brings the opened document into view, since a search result can sit far above it', () => {
    // Search results render above the library, so the inspector opened by a
    // result's `?doc=` link was ~1,800px below the click and looked like nothing
    // happened (found in the sandbox 2026-11-21).
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      listReturns([linked]);
      const { rerender } = render(libraryTree());
      // Control: rendering the library with no link moves nothing.
      expect(scrollIntoView).not.toHaveBeenCalled();

      searchParams = new URLSearchParams('doc=77');
      rerender(libraryTree());

      expect(screen.getByTestId('viewer-mime')).toHaveTextContent('text/plain');
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('waits for the list rather than reporting a miss while it loads', () => {
    listReturns([], false);
    searchParams = new URLSearchParams('doc=77');
    renderLibrary();

    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('opens nothing when no document is linked', () => {
    listReturns([linked]);
    renderLibrary();

    expect(screen.getByTestId('viewer-mime')).toHaveTextContent('none');
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(routerReplace).not.toHaveBeenCalled();
  });
});

// ── Empty states (docs/design-system/patterns/empty-states.md §2) ──

const READY = { isLoading: false, isSuccess: true, isPlaceholderData: false, error: null, refetch: () => undefined };

function checklistRow(id: number, templateKey: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    templateKey,
    title,
    category: 'governing_documents',
    documentId: null,
    documentState: null,
    isConditional: false,
    isApplicable: true,
    status: 'unsatisfied',
    ...extra,
  };
}

const CONDO_ROWS = [
  checklistRow(1, '718_declaration', 'Declaration of Condominium & Amendments'),
  checklistRow(2, '718_bylaws', 'Bylaws & Amendments'),
];

const DOC = {
  id: 1,
  title: 'Board Packet',
  description: null,
  fileName: 'board.pdf',
  fileSize: 1024,
  mimeType: 'application/pdf',
  categoryId: 1,
  createdAt: '2026-03-25T12:00:00.000Z',
  uploadedBy: null,
};

describe('empty states', () => {
  beforeEach(() => {
    searchParams = new URLSearchParams();
    categoriesMock.current = [];
    localStorage.clear();
    useDocumentsMock.mockReturnValue({ ...READY, data: [] });
    useComplianceChecklistMock.mockReturnValue({ ...READY, data: CONDO_ROWS } as never);
  });

  it('a manager on an empty condo library gets the setup guide, and the library chrome steps aside', async () => {
    renderLibrary();
    expect(await screen.findByRole('heading', { level: 2, name: 'Post the records owners can see' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add file: Declaration of Condominium & Amendments' })).toBeTruthy();
    // The hero owns the action: no toolbar primary, no search, no views, no counts strip.
    expect(screen.queryByRole('button', { name: 'Open upload panel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'List' })).toBeNull();
    expect(screen.queryByText(/statutory records/i)).toBeNull();
    // Secondary actions that make sense with no data stay.
    expect(screen.getByRole('link', { name: /Author Document/ })).toBeTruthy();
  });

  it('a tenant with nothing posted gets the calm waiting state, no steps and no counts', () => {
    renderLibrary({ communityType: 'apartment', hasCompliance: false, canReadCompliance: false, userRole: 'resident', isUnitOwner: false });
    expect(screen.getByRole('heading', { level: 2, name: 'Your community\u2019s documents will appear here' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'How you\'ll hear' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Setup steps' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'List' })).toBeNull();
    expect(screen.queryByText(/of \d+/)).toBeNull();
  });

  it('after the first file a Continue setup bar shows; dismissing it leaves a way back', () => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    renderLibrary();
    const bar = screen.getByRole('region', { name: 'Continue setup' });
    expect(bar.textContent).toContain('0 of 2');
    expect(bar.textContent).toContain('Next: Declaration of Condominium & Amendments');
    fireEvent.click(screen.getByRole('button', { name: 'Hide setup for now' }));
    expect(screen.queryByRole('region', { name: 'Continue setup' })).toBeNull();
    expect(localStorage.getItem('propertypro:setup-dismissed:documents:9')).toBe('true');
    expect(screen.getByRole('button', { name: 'Setup guide' })).toBeTruthy();
  });

  it('shows no bar once every required record is posted', () => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    useComplianceChecklistMock.mockReturnValue({
      ...READY,
      data: CONDO_ROWS.map((r) => ({ ...r, documentId: 1, documentState: 'posted' })),
    } as never);
    renderLibrary();
    expect(screen.queryByRole('region', { name: 'Continue setup' })).toBeNull();
  });

  it('a filter that hides every row says so and offers Clear filters', () => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    renderLibrary();
    expect(screen.getByTestId('table-empty-message').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Drafts/ }));
    expect(screen.getByTestId('table-empty-message').textContent).toBe('No documents match these filters.');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('table-empty-message').textContent).toBe('');
  });

  it('while the record list is still loading, an empty list waits: no plain empty state, no toolbar', () => {
    useComplianceChecklistMock.mockReturnValue({ isLoading: true, isSuccess: false, error: null, data: undefined } as never);
    renderLibrary();
    expect(screen.queryByText(/Build your document library/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open upload panel' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'List' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Post the records owners can see' })).toBeNull();
  });

  it('says so, with Try again, when the record list fails to load', () => {
    const refetch = vi.fn();
    useComplianceChecklistMock.mockReturnValue({ isLoading: false, isSuccess: false, isError: true, error: new Error('x'), data: undefined, refetch } as never);
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    renderLibrary();
    expect(screen.getByText("We couldn't load your record list.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('offers no Timeline where there are no statutory records to put on it', () => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    renderLibrary({ communityType: 'apartment', hasCompliance: false });
    expect(screen.getByRole('tab', { name: 'List' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Timeline' })).toBeNull();
  });
});

// The page frame: one PageLayout whose header owns the h1, the view tabs and
// the single filled button.
describe('the page frame', () => {
  const frame = () => document.querySelector('[data-page-template="list"]') as HTMLElement | null;
  const header = () => frame()?.querySelector('[data-page-header]') as HTMLElement;

  beforeEach(() => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    useComplianceChecklistMock.mockReturnValue({ data: [], isLoading: false, isSuccess: true, error: null } as never);
    searchParams = new URLSearchParams();
  });

  it('is one list page with exactly one h1, "Documents"', () => {
    renderLibrary();
    expect(frame()).not.toBeNull();
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Documents');
    expect(frame()?.contains(h1s[0] as HTMLElement)).toBe(true);
  });

  it('puts the view tabs after the header, not inside it', () => {
    renderLibrary();
    const tablist = screen.getByRole('tablist', { name: 'View' });
    expect(header().contains(tablist)).toBe(false);
    expect(header().compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has one filled primary, Upload Document; Search, E-Sign and Author Document are outlined', () => {
    renderLibrary();
    const filled = Array.from(header().querySelectorAll('a, button')).filter((el) =>
      el.className.split(/\s+/).includes('bg-interactive'),
    );
    expect(filled.map((el) => el.getAttribute('aria-label'))).toEqual(['Open upload panel']);
    expect(within(header()).getByRole('button', { name: /Search/ })).toHaveClass('border-edge');
    expect(within(header()).getByRole('link', { name: /E-Sign/ })).toHaveClass('border-edge');
    expect(within(header()).getByRole('link', { name: /Author Document/ })).toHaveClass('border-edge');
  });

  it('steps the upload toggle down to an outline while the panel is open', () => {
    renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Open upload panel' }));
    const close = screen.getByRole('button', { name: 'Close upload panel' });
    expect(close).toHaveTextContent('Cancel');
    expect(close).not.toHaveClass('bg-interactive');
  });

  it('keeps the real header while the list loads', () => {
    useDocumentsMock.mockReturnValue({ ...READY, isLoading: true, isSuccess: false, data: undefined });
    renderLibrary();
    expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeTruthy();
  });

  it('keeps the real header, and the error banner with Try again, when the list fails', () => {
    useDocumentsMock.mockReturnValue({ ...READY, isSuccess: false, data: undefined, error: new Error('boom') });
    renderLibrary();
    expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeTruthy();
    expect(screen.getByText("We couldn't load these documents.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('keeps the real header on the setup screen, with no view tabs', () => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [] });
    useComplianceChecklistMock.mockReturnValue({
      data: [checklistRow(1, 'declaration', 'Declaration of Condominium & Amendments')],
      isLoading: false,
      isSuccess: true,
      error: null,
    } as never);
    renderLibrary();
    expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('every view tab points at its panel', () => {
  beforeEach(() => {
    useDocumentsMock.mockReturnValue({ ...READY, data: [DOC] });
    useComplianceChecklistMock.mockReturnValue({ data: [], isLoading: false, isSuccess: true, error: null } as never);
  });
  afterEach(() => {
    searchParams = new URLSearchParams();
  });

  const expectPaired = (count: number) => {
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(count);
    for (const tab of tabs) {
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).toHaveAttribute('role', 'tabpanel');
    }
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { selected: true }).id);
    expect(panel).not.toBeEmptyDOMElement();
  };

  it.each([
    ['list', null],
    ['board', 'board view'],
    ['timeline', 'timeline view'],
  ])('on %s', async (view, body) => {
    searchParams = new URLSearchParams(`view=${view}`);
    const { container } = renderLibrary();
    if (body) await screen.findByText(body);
    expectPaired(3);
    const ids = (await axe(container)).violations.map((v) => v.id);
    expect(ids).not.toContain('aria-valid-attr-value');
  });

  it('keeps tabs and panels paired where there is no Timeline', () => {
    renderLibrary({ canReadCompliance: false });
    expectPaired(2);
  });
});
