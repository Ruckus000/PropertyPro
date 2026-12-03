// @vitest-environment jsdom
/**
 * The condo/HOA dashboard page composes the urgency-first overview (D13-D20).
 * The page is called and `DashboardPanels` is rendered for real; only the
 * loaders, auth and the two heavy children (checklist, activity feed) are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

const NOW = new Date();

const mocks = vi.hoisted(() => ({
  membership: { current: {} as Record<string, unknown> },
  requestHeaders: { current: new Headers() },
  data: { current: {} as Record<string, unknown> },
  overview: { current: {} as Record<string, unknown> },
  canWrite: { current: (_r: string, _t: string, _resource: string) => true as boolean },
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock('next/headers', () => ({ headers: async () => mocks.requestHeaders.current }));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: async () => 'user-1',
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: async () => mocks.membership.current,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: () => ({ communityId: 42 }),
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/queries/cross-community', () => ({ getAuthorizedCommunityIds: vi.fn() }));
vi.mock('@/lib/db/access-control', () => ({
  canActAsBoard: (m: { isAdmin: boolean; designation: string | null }) => m.isAdmin || m.designation !== null,
  checkPermissionV2: (role: string, type: string, resource: string) => mocks.canWrite.current(role, type, resource),
}));
vi.mock('@/lib/dashboard/load-dashboard-data', () => ({ loadDashboardData: async () => mocks.data.current }));
vi.mock('@/lib/dashboard/load-dashboard-overview', () => ({
  loadDashboardOverview: async () => mocks.overview.current,
}));
vi.mock('@/lib/dashboard/load-website-live-card', () => ({ loadWebsiteLiveCard: async () => null }));
vi.mock('@/components/website-home/website-live-card', () => ({ WebsiteLiveCard: () => null }));
vi.mock('@/components/onboarding/onboarding-checklist', () => ({ OnboardingChecklist: () => null }));
vi.mock('@/components/dashboard/ClaimRootBanner', () => ({ ClaimRootBanner: () => null }));
vi.mock('@/components/ErrorBoundary', () => ({ ErrorBoundary: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/compliance/compliance-activity-feed', () => ({
  ComplianceActivityFeed: () => <section data-testid="activity-feed" />,
}));

import { formatDeadlineStamp } from '@/lib/meetings/meeting-status';
import DashboardPage from '@/app/(authenticated)/dashboard/page';

const MANAGER = {
  role: 'root_manager',
  isAdmin: true,
  isUnitOwner: false,
  designation: null,
  communityType: 'condo_718',
  subscriptionPlan: 'professional',
  communityName: 'Sunset Condos',
  timezone: 'America/New_York',
};
const BOARD = { ...MANAGER, role: 'resident', isAdmin: false, isUnitOwner: true, designation: 'board_member' };
const OWNER = { ...MANAGER, role: 'resident', isAdmin: false, isUnitOwner: true, designation: null };

const NEXT_WEEK = new Date(NOW.getTime() + 3 * 86_400_000);

const OPEN_DATA = {
  communityName: 'Sunset Condos',
  firstName: 'Pat',
  timezone: 'America/New_York',
  announcements: [],
  meetings: [],
  violationSummary: { total: 3, byStatus: { reported: 2, noticed: 1, resolved: 9 } },
  pendingSigners: [],
  openMaintenanceCount: 5,
};

function overviewWith(overrides: Record<string, unknown> = {}) {
  return {
    checklist: {
      ok: true,
      value: [
        {
          id: 1,
          status: 'overdue',
          templateKey: 'x',
          title: 'Post the budget',
          deadline: new Date(NOW.getTime() - 86_400_000).toISOString(),
          statuteReference: '§718.111',
          category: 'financial_records',
          documentId: null,
          documentPostedAt: null,
          isConditional: false,
          isApplicable: true,
        },
      ],
    },
    meetings30d: {
      ok: true,
      value: [{ id: 7, title: 'Board meeting', meetingType: 'board', startsAt: NEXT_WEEK, noticePostedAt: null }],
    },
    hearings: { ok: true, value: [] },
    ...overrides,
  };
}

/** Render the streamed panels of the real page. */
async function renderPage() {
  const tree = (await DashboardPage({ searchParams: Promise.resolve({}) })) as ReactElement;
  const find = (node: ReactNode): ReactElement | null => {
    if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
    if (!node || typeof node !== 'object' || !('type' in node)) return null;
    const el = node as ReactElement<{ children?: ReactNode }>;
    if (typeof el.type === 'function' && el.type.name === 'DashboardPanels') return el;
    return find(el.props?.children);
  };
  const panels = find(tree)!;
  const out = await (panels.type as (p: unknown) => Promise<ReactNode>)(panels.props);
  return render(<>{out}</>);
}

beforeEach(() => {
  mocks.membership.current = MANAGER;
  mocks.requestHeaders.current = new Headers();
  mocks.data.current = OPEN_DATA;
  mocks.overview.current = overviewWith();
  mocks.canWrite.current = () => true;
});

/** The band cell holding a figure's label. */
function figureOf(label: string): HTMLElement {
  return screen.getByText(label, { selector: 'dt' }).parentElement as HTMLElement;
}

describe('the condo dashboard composition', () => {
  it('manager sees hero, queue, agenda, actions, tiles, activity', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument();
    expect(screen.getByText('1 required item is late.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument();
    // Quick action + the announcements card's own button.
    expect(screen.getAllByRole('link', { name: 'New announcement' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Open violations')).toBeInTheDocument();
    expect(screen.getByText('Open maintenance requests')).toBeInTheDocument();
    expect(await screen.findByTestId('activity-feed')).toBeInTheDocument();
    // Positive control for the "absent on failure" assertion in the checklist-failure test.
    expect(screen.getByText(/checklist documents are posted\./)).toBeInTheDocument();
    // The maintenance figure links for the manager.
    expect(figureOf('Open maintenance requests').querySelector('a')).toHaveAttribute(
      'href',
      '/maintenance?communityId=42',
    );
  });

  it('board seat sees queue but no activity feed', async () => {
    mocks.membership.current = BOARD;
    mocks.canWrite.current = (_r, _t, resource) => resource !== 'audit';
    await renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument();
    expect(screen.queryByTestId('activity-feed')).toBeNull();
    // Board seats are residents: /maintenance lists only their own requests, so the count is not a link.
    expect(figureOf('Open maintenance requests').querySelector('a')).toBeNull();
  });

  it('owner sees no queue and no maintenance tile', async () => {
    mocks.membership.current = OWNER;
    mocks.canWrite.current = () => false;
    mocks.overview.current = overviewWith({ checklist: null, hearings: null });
    await renderPage();
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).toBeNull();
    expect(screen.queryByText('Open maintenance requests')).toBeNull();
    expect(screen.getByText('Open violations')).toBeInTheDocument();
  });

  it('is a canvas page: an h1 Dashboard, the sentence as its description, a band of three figures, no greeting', async () => {
    const { container } = await renderPage();
    expect(container.querySelector('[data-page-template="canvas"]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    const header = container.querySelector('[data-page-header]') as HTMLElement;
    expect(within(header).getByText('1 required item is late.')).toBeInTheDocument();
    expect(within(header).getByText('Late items')).toBeInTheDocument();
    const band = container.querySelector('dl') as HTMLElement;
    expect(within(band).getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Open violations',
      'Open maintenance requests',
      'Upcoming meetings',
    ]);
    expect(screen.queryByRole('heading', { name: /Welcome/ })).toBeNull();
    // The next meeting is the meetings figure's meta line.
    expect(within(band).getByText(/^Next: Board meeting, /)).toBeInTheDocument();
  });

  it('a compliance row posted late reads Posted … late, never overdue', async () => {
    const deadline = new Date(NOW.getTime() - 10 * 86_400_000).toISOString();
    const postedAt = new Date(NOW.getTime() - 7 * 86_400_000).toISOString();
    const base = (overviewWith().checklist as { value: Record<string, unknown>[] }).value[0]!;
    mocks.overview.current = overviewWith({
      meetings30d: { ok: true, value: [] },
      checklist: {
        ok: true,
        value: [{ ...base, deadline, clock: { state: 'met_late', deadline, postedAt, basis: 'statute' } }],
      },
    });
    await renderPage();
    const row = screen.getByText('Post the budget').closest('li') as HTMLElement;
    expect(within(row).getByText('Posted 3 days late')).toBeInTheDocument();
    // The whole section, header counts included: a late-posted record is not overdue.
    const section = screen.getByRole('region', { name: 'Needs attention' });
    expect(section.textContent).not.toMatch(/overdue/i);
    // It keeps its date, because the late chip prints none.
    expect(within(row).getByText(/^Was due /)).toBeInTheDocument();
    // The page header counts what the queue header counts: nothing is owed.
    const header = document.querySelector('[data-page-header]') as HTMLElement;
    expect(header.textContent).not.toMatch(/required items? (is|are) late/);
    expect(within(header).queryByText('Late items')).toBeNull();
  });

  it('a late-posted clock with no posted time keeps its tier word and its words', async () => {
    const deadline = new Date(NOW.getTime() - 10 * 86_400_000).toISOString();
    const base = (overviewWith().checklist as { value: Record<string, unknown>[] }).value[0]!;
    mocks.overview.current = overviewWith({
      meetings30d: { ok: true, value: [] },
      checklist: {
        ok: true,
        value: [{ ...base, deadline, clock: { state: 'met_late', deadline, postedAt: null, basis: 'statute' } }],
      },
    });
    await renderPage();
    const row = screen.getByText('Post the budget').closest('li') as HTMLElement;
    expect(row.querySelector('[data-basis]')).toBeNull();
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    expect(within(row).getByText(/^Was due /)).toBeInTheDocument();
  });

  it('an open compliance clock draws the chip with the community-zone stamp and no second date line', async () => {
    const deadline = new Date(NOW.getTime() + 3 * 86_400_000).toISOString();
    const base = (overviewWith().checklist as { value: Record<string, unknown>[] }).value[0]!;
    mocks.overview.current = overviewWith({
      checklist: {
        ok: true,
        value: [
          { ...base, status: 'unsatisfied', deadline, clock: { state: 'open', deadline, postedAt: null, basis: 'product_default' } },
        ],
      },
    });
    const { container } = await renderPage();
    const row = screen.getByText('Post the budget').closest('li') as HTMLElement;
    expect(row.querySelector('[data-basis="product_default"]')).not.toBeNull();
    // The chip prints the community-zone stamp (New York), and no second date line follows it.
    expect(within(row).getByText(formatDeadlineStamp(deadline, 'America/New_York'))).toBeInTheDocument();
    expect(row.textContent).not.toMatch(/Due [A-Z][a-z]{2}/);
    expect(container.querySelector('[data-page-template="canvas"]')).not.toBeNull();
  });

  it('checklist failure keeps queue and agenda', async () => {
    mocks.overview.current = overviewWith({ checklist: { ok: false } });
    await renderPage();
    // Hero without readiness; the queue still lists the meeting notice rows and carries the one banner.
    expect(screen.queryByText(/checklist documents are posted/)).toBeNull();
    const queue = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(queue).getByText(/couldn't load/i)).toBeInTheDocument();
    expect(screen.getAllByText(/couldn't load/i)).toHaveLength(1);
    // Rows from the sources that loaded are still listed (meeting notice for the fixture meeting).
    expect(within(queue).getByText('Post notice for Board meeting')).toBeInTheDocument();
    const agenda = screen.getByRole('region', { name: 'This week' });
    expect(within(agenda).getByText('Board meeting')).toBeInTheDocument();
  });

  it('a failed checklist read with nothing else due is not an all-clear (R16)', async () => {
    mocks.overview.current = overviewWith({
      checklist: { ok: false },
      // Notice posted, so no meeting-notice row either.
      meetings30d: {
        ok: true,
        value: [{ id: 7, title: 'Board meeting', meetingType: 'board', startsAt: NEXT_WEEK, noticePostedAt: new Date(NOW.getTime() - 86_400_000) }],
      },
    });
    await renderPage();
    expect(screen.queryByText("You're up to date.")).toBeNull();
    expect(screen.getByText("We couldn't check everything.")).toBeInTheDocument();
    expect(screen.getByText(/Part of your to-do list didn't load/)).toBeInTheDocument();
  });

  it('failed meetings read never renders as "no meetings" (R11)', async () => {
    mocks.membership.current = OWNER;
    mocks.canWrite.current = () => false;
    mocks.overview.current = overviewWith({ checklist: null, hearings: null, meetings30d: { ok: false } });
    await renderPage();
    expect(screen.queryByText(/No meetings are scheduled/)).toBeNull();
    expect(screen.getByText("We couldn't load this week's schedule. Please refresh the page.")).toBeInTheDocument();
    // The figure says so in words and draws no number: not a zero, not an omission.
    const figure = figureOf('Upcoming meetings');
    expect(within(figure).getByText("Couldn't load")).toBeInTheDocument();
    expect(figure.textContent).not.toMatch(/\b0\b/);
    // Control: the other tile still renders.
    expect(screen.getByText('Open violations')).toBeInTheDocument();
  });

  it('a resident with no meetings sees a zero in the band, not a failure', async () => {
    mocks.membership.current = OWNER;
    mocks.canWrite.current = () => false;
    mocks.overview.current = overviewWith({ checklist: null, hearings: null, meetings30d: { ok: true, value: [] } });
    await renderPage();
    // The band says it: a zero is a count, and the sentence no longer repeats it.
    const figure = figureOf('Upcoming meetings');
    expect(within(figure).getByText('0')).toBeInTheDocument();
    expect(within(figure).queryByText(/^Next: /)).toBeNull();
  });

  it('essentials owner sees no violations tile', async () => {
    mocks.membership.current = { ...OWNER, subscriptionPlan: 'essentials' };
    mocks.overview.current = overviewWith({ checklist: null, hearings: null });
    await renderPage();
    expect(screen.queryByText('Open violations')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Report a problem' })).toBeNull();
  });

  it('support session hides the primary Upload button', async () => {
    const greetingRow = () => document.querySelector('[data-page-header]') as HTMLElement;
    await renderPage();
    expect(screen.getByRole('link', { name: 'Schedule meeting' })).toBeInTheDocument();
    expect(within(greetingRow()).getByRole('link', { name: 'Upload document' })).toBeInTheDocument();
    // 44px touch target on mobile, 32px from md up: the Button primitive carries both.
    const uploadClass = within(greetingRow()).getByRole('link', { name: 'Upload document' }).className;
    expect(uploadClass).toContain('h-11');
    expect(uploadClass).toContain('md:h-8');
    document.body.innerHTML = '';
    mocks.requestHeaders.current = new Headers({ 'x-support-session-id': '7', 'x-support-community-id': '42' });
    await renderPage();
    expect(within(greetingRow()).queryByRole('link', { name: 'Upload document' })).toBeNull();
    // Write quick actions go too; the read-only blocks still render.
    expect(screen.queryByRole('link', { name: 'Schedule meeting' })).toBeNull();
    expect(screen.getByText('Open violations')).toBeInTheDocument();
  });
});
