import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { ComplianceActivityFeed } from '../compliance-activity-feed';

// Mock the history modal so we can assert open prop without rendering the
// full AuditTrailViewer (which fetches its own data).
vi.mock('../compliance-activity-history-modal', () => ({
  ComplianceActivityHistoryModal: ({
    open,
    communityId,
  }: {
    open: boolean;
    communityId: number;
  }) =>
    open ? (
      <div data-testid="history-sheet-open" data-community-id={communityId}>
        activity history modal
      </div>
    ) : null,
}));

const mockFetch = vi.fn() as Mock;
vi.stubGlobal('fetch', mockFetch);

function wrapper({ children }: PropsWithChildren) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ComplianceActivityFeed', () => {
  it('renders the actor display name from the API users map', async () => {
    mockFetch.mockReturnValue(
      jsonResponse({
        data: {
          data: [
            {
              id: 1,
              userId: 'user-uuid-1',
              action: 'create',
              resourceType: 'document',
              resourceId: '42',
              metadata: { itemTitle: 'Bylaws' },
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { nextCursor: null, hasMore: false },
          users: { 'user-uuid-1': 'Jane Manager' },
        },
      }),
    );

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    expect(await screen.findByText('Jane Manager')).toBeTruthy();
    expect(screen.getByText('Bylaws')).toBeTruthy();
    // The full UUID should NOT appear anywhere on screen.
    expect(screen.queryByText(/user-uuid-1/)).toBeNull();
  });

  it('opens the history sheet when "View all history" is clicked', async () => {
    mockFetch.mockReturnValue(
      jsonResponse({
        data: [],
        pagination: { nextCursor: null, hasMore: false },
        users: {},
      }),
    );

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    const trigger = await screen.findByRole('button', { name: /view all history/i });
    expect(screen.queryByTestId('history-sheet-open')).toBeNull();

    await act(async () => {
      fireEvent.click(trigger);
    });

    const sheet = await screen.findByTestId('history-sheet-open');
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute('data-community-id')).toBe('42');
  });

  it('hides the entire panel when the API returns 403 (no audit:read permission)', async () => {
    mockFetch.mockReturnValue(jsonResponse({ error: { message: 'Forbidden' } }, 403));

    const { container } = render(<ComplianceActivityFeed communityId={42} />, {
      wrapper,
    });

    await waitFor(() => {
      expect(container.children.length).toBe(0);
    });
    expect(screen.queryByRole('heading', { name: /recent activity/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /view all history/i })).toBeNull();
  });

  it('keeps the header + trigger visible on non-403 errors so users can still drill into history', async () => {
    mockFetch.mockReturnValue(jsonResponse({ error: { message: 'Boom' } }, 500));

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    expect(
      await screen.findByRole('button', { name: /view all history/i }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: /recent activity/i })).toBeTruthy();
    expect(screen.getByText(/couldn't load recent activity/i)).toBeTruthy();
  });

  it('names PropertyPro, as the Audit Trail does, when the entry has no userId', async () => {
    mockFetch.mockReturnValue(
      jsonResponse({
        data: {
          data: [
            {
              id: 7,
              userId: null,
              action: 'mark_applicable',
              resourceType: 'checklist_item',
              resourceId: '99',
              metadata: { itemTitle: 'Insurance' },
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { nextCursor: null, hasMore: false },
          users: {},
        },
      }),
    );

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    expect(await screen.findByText('Insurance')).toBeTruthy();
    expect(screen.getByText(/PropertyPro \(automatic\)/).closest('p')).toHaveTextContent(
      'PropertyPro (automatic) marked as applicable again: Insurance',
    );
  });

  it('keeps the page-level widget alive when the API returns a malformed 200 payload', async () => {
    mockFetch.mockReturnValue(jsonResponse({ data: { rows: [] } }));

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    expect(
      await screen.findByRole('button', { name: /view all history/i }),
    ).toBeTruthy();
    expect(screen.getByText(/couldn't load recent activity/i)).toBeTruthy();
  });

  it('drops malformed activity rows before rendering', async () => {
    mockFetch.mockReturnValue(
      jsonResponse({
        data: {
          data: [
            { id: 1 },
            {
              id: 2,
              userId: null,
              action: 'link_document',
              resourceType: 'compliance_checklist_item',
              resourceId: '2',
              metadata: { itemTitle: 'Budget' },
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { nextCursor: null, hasMore: false },
          users: {},
        },
      }),
    );

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    expect(await screen.findByText('Budget')).toBeTruthy();
    expect(screen.getByText(/linked a document/i)).toBeTruthy();
  });
  it('an automatic link says it was automatic, after whom posted the document', async () => {
    mockFetch.mockReturnValue(
      jsonResponse({
        data: {
          data: [
            {
              id: 3,
              userId: 'u-1',
              action: 'link_document',
              resourceType: 'compliance_checklist_item',
              resourceId: '3',
              metadata: { itemTitle: 'Budget', linkedBy: 'auto_match', templateKey: '718_budget' },
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { nextCursor: null, hasMore: false },
          users: { 'u-1': 'Maria Lopez' },
        },
      }),
    );

    render(<ComplianceActivityFeed communityId={42} />, { wrapper });

    const line = (await screen.findByText('Budget')).closest('p') as HTMLElement;
    expect(line).toHaveTextContent(
      'PropertyPro (automatic) linked a document to the checklist item Budget after Maria Lopez posted the document',
    );
    // Not "Maria Lopez linked a document": she posted it; the link was automatic.
    expect(line).not.toHaveTextContent(/Maria Lopez linked a document/);
  });

  describe('reads like the Audit Trail page, never a database id', () => {
    const DANA = 'dddddddd-1111-2222-3333-444444444444';
    const LEFT = 'eeeeeeee-1111-2222-3333-444444444444';

    function row(overrides: Record<string, unknown>) {
      return {
        id: 1,
        userId: DANA,
        communityId: 42,
        action: 'create',
        resourceType: 'announcement',
        resourceId: '98765',
        oldValues: null,
        newValues: null,
        metadata: null,
        createdAt: new Date().toISOString(),
        ...overrides,
      };
    }

    async function renderRow(
      overrides: Record<string, unknown>,
      resources?: Record<string, { name: string; startsAt?: string }>,
    ): Promise<string> {
      mockFetch.mockReturnValue(
        jsonResponse({
          data: {
            data: [row(overrides)],
            pagination: { nextCursor: null, hasMore: false },
            // The server's placeholder for a person who has left.
            users: { [DANA]: 'Dana Whitfield', [LEFT]: `User ${LEFT.slice(0, 8)}` },
            ...(resources ? { resources } : {}),
          },
        }),
      );
      const { container } = render(<ComplianceActivityFeed communityId={42} />, { wrapper });
      await screen.findByText(/just now/);
      return container.querySelector('p')!.textContent!.trim();
    }

    it('names the announcement, using the title the server looked up', async () => {
      expect(
        await renderRow({}, { 'announcement:98765': { name: 'Exterior painting begins in January' } }),
      ).toBe('Dana Whitfield posted the announcement Exterior painting begins in January');
    });

    it('names the meeting a notice was posted for', async () => {
      expect(
        await renderRow(
          { action: 'meeting_notice_posted', resourceType: 'meeting' },
          { 'meeting:98765': { name: 'Budget Meeting' } },
        ),
      ).toBe('Dana Whitfield posted the notice for Budget Meeting');
    });

    it('uses the title the row recorded when the item can no longer be looked up', async () => {
      expect(
        await renderRow({ action: 'delete', resourceType: 'document', oldValues: { title: 'Budget 2025' } }, {}),
      ).toBe('Dana Whitfield deleted the document Budget 2025');
    });

    it.each([
      ['no name is known', { resourceType: 'vendor' }, 'Dana Whitfield added a vendor'],
      [
        'a link records no item title',
        { action: 'link_document', resourceType: 'compliance_checklist_item' },
        'Dana Whitfield linked a document to the compliance checklist',
      ],
      [
        'an automatic link records no item title',
        {
          action: 'link_document',
          resourceType: 'compliance_checklist_item',
          metadata: { linkedBy: 'auto_match' },
        },
        'PropertyPro (automatic) linked a document to the compliance checklist after Dana Whitfield posted the document',
      ],
      [
        'the actor has left',
        { userId: LEFT, resourceType: 'vendor' },
        'A former member added a vendor',
      ],
      [
        'the actor of an automatic link has left',
        {
          userId: LEFT,
          action: 'link_document',
          resourceType: 'compliance_checklist_item',
          metadata: { linkedBy: 'auto_match' },
        },
        'PropertyPro (automatic) linked a document to the compliance checklist after a former member posted the document',
      ],
      [
        'the action and item type are both unknown',
        { action: 'mystery_thing_happened', resourceType: 'mystery_thing' },
        'Dana Whitfield did “mystery thing happened”',
      ],
    ])('says a plain sentence when %s', async (_case, overrides, sentence) => {
      expect(await renderRow(overrides)).toBe(sentence);
    });
  });
});
