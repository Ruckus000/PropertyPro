/**
 * A page header's place mark is the sidebar's icon for that section. The two
 * are passed separately (PageHeader must not import nav-config), so nothing
 * but this test keeps them equal: Board showed speech bubbles beside a ballot
 * in the sidebar, and Insurance showed a shield, which is Compliance's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

const { thread } = vi.hoisted(() => ({ thread: { current: {} as Record<string, unknown> } }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/communities/7/board/polls',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/help/help-widget-provider', () => ({ useHelpWidgetOptional: () => null }));
vi.mock('@/hooks/use-board', () => ({
  useBoardForumThread: () => thread.current,
  useCreateForumReply: () => ({}),
  useDeleteForumReply: () => ({}),
  useUpdateForumThread: () => ({}),
}));
vi.mock('@/hooks/use-user-names', () => ({ useUserNames: () => ({ getName: () => '' }) }));
vi.mock('@/components/insurance/insurance-summary-section', () => ({ InsuranceSummarySection: () => null }));
vi.mock('@/components/insurance/wind-mitigation-section', () => ({ WindMitigationSection: () => null }));
vi.mock('@/hooks/use-wind-mitigation', () => ({
  useWindMitigationReports: () => ({ data: undefined, isLoading: true, isError: false }),
  useDeleteWindMitigationReport: () => ({}),
}));
vi.mock('@/components/insurance/wind-mitigation-form-dialog', () => ({ WindMitigationFormDialog: () => null }));

import { NAV_ITEMS } from '@/components/layout/nav-config';
import { BoardFrame, BoardProvider } from '@/components/board/board-chrome';
import { ForumThreadDetail } from '@/components/board/forum/forum-thread-detail';
import { InsuranceHubPage } from '@/components/insurance/insurance-hub-page';
import { WindMitigationReportDetail } from '@/components/insurance/wind-mitigation-report-detail';

/** The shapes inside an icon: equal for the same icon, whatever its size or class. */
function shapes(ui: ReactElement, selector: string): string {
  const { container, unmount } = render(ui);
  const svg = container.querySelector(selector);
  expect(svg).not.toBeNull();
  const html = svg!.innerHTML;
  expect(html).not.toBe('');
  unmount();
  return html;
}

function sidebarIcon(id: string): string {
  const item = NAV_ITEMS.find((candidate) => candidate.id === id);
  expect(item).toBeDefined();
  const Icon = item!.icon;
  return shapes(<Icon />, 'svg');
}

describe('a page header uses its section\'s sidebar icon', () => {
  it.each<[string, string, ReactElement]>([
    [
      'board',
      'Community Board',
      <BoardProvider key="b" communityId={7} electionsEnabled={false} electionsPendingReview={false}>
        <BoardFrame records="cards" description="d">
          x
        </BoardFrame>
      </BoardProvider>,
    ],
    [
      'insurance',
      'Insurance',
      <InsuranceHubPage key="i" communityId={7} communityName="Sunset" canManage={false} ownUnits={[]} />,
    ],
    [
      'insurance',
      'the wind-mitigation report',
      <WindMitigationReportDetail
        key="w"
        communityId={7}
        communityName="Sunset"
        canManage={false}
        reportId={9}
        hubHref="/communities/7/insurance"
        reportName="Report"
      />,
    ],
  ])('%s: %s', (id, _page, ui) => {
    expect(shapes(ui, '[data-page-header] [aria-hidden="true"] > svg')).toBe(sidebarIcon(id));
  });

  describe('board: a forum thread, in every state', () => {
    const LOADED = {
      thread: {
        id: 1,
        title: 'Parking',
        body: 'b',
        authorUserId: 'a',
        isPinned: false,
        isLocked: false,
        createdAt: '2026-04-10T14:00:00.000Z',
        updatedAt: '2026-04-10T14:00:00.000Z',
      },
      replies: [],
    };
    beforeEach(() => {
      thread.current = {};
    });

    it.each([
      ['loading', { data: undefined, isLoading: true, error: null }],
      ['failed', { data: undefined, isLoading: false, error: new Error('no') }],
      ['missing', { data: null, isLoading: false, error: null }],
      ['shown', { data: LOADED, isLoading: false, error: null }],
    ])('%s', (_state, query) => {
      thread.current = query;
      const ui = (
        <ForumThreadDetail communityId={7} threadId={1} currentUserId="u" isAdmin={false} canModerateReplies={false} />
      );
      expect(shapes(ui, '[data-page-header] [aria-hidden="true"] > svg')).toBe(sidebarIcon('board'));
    });
  });
});
