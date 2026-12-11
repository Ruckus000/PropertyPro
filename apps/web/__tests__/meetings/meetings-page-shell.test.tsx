/**
 * MeetingsPageShell — three readings of one set, one at a time.
 *
 * Before: the calendar, the selected day, an empty-state card and an
 * "Email Calendar Reminders" card all stacked on one page — five cards
 * competing for the same glance. The design prototype (pp-meetings.js) puts a
 * Calendar / Schedule / Minutes switcher in the page toolbar, shows one view at
 * a time, and carries exactly one piece of cross-view context: the next notice
 * owed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeetingListItem } from '@/hooks/use-meetings';

const routerReplace = vi.fn();
let search = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: routerReplace, push: vi.fn() }),
  usePathname: () => '/communities/3/meetings',
  useSearchParams: () => search,
}));

const refetchEvents = vi.fn();
const refetchMeetings = vi.fn();
let meetingsData: MeetingListItem[] = [];
let meetingsLoading = false;
let meetingsError = false;
let staleOnError = false;
let eventsData: unknown[] = [];

vi.mock('@/hooks/use-meetings', () => ({
  useCalendarEvents: () => ({ data: eventsData, isLoading: false, isError: false, refetch: refetchEvents }),
  useMeetings: () => ({
    data: meetingsLoading || (meetingsError && !staleOnError) ? undefined : meetingsData,
    isLoading: meetingsLoading,
    isSuccess: !meetingsLoading && !meetingsError,
    isError: meetingsError,
    refetch: refetchMeetings,
  }),
  usePostMeetingNotice: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const monthGridSpy = vi.fn();
vi.mock('@/components/calendar/month-grid', () => ({
  MonthGrid: () => {
    monthGridSpy();
    return <div>Month Grid</div>;
  },
}));
vi.mock('@/components/calendar/day-detail-panel', () => ({
  DayDetailPanel: () => <div>Day Panel</div>,
}));
vi.mock('@/components/calendar/meeting-detail-modal', () => ({
  MeetingDetailModal: ({ meetingId }: { meetingId: number }) => <div>Detail {meetingId}</div>,
}));
vi.mock('@/components/meetings/meeting-form', () => ({
  MeetingForm: (p: { initialMeetingType?: string; onClose: () => void }) => (
    <div data-testid="meeting-form" data-type={p.initialMeetingType ?? ''}>
      Meeting Form
      <button type="button" onClick={p.onClose}>
        Close form
      </button>
    </div>
  ),
}));

import { MeetingsPageShell } from '@/components/meetings/meetings-page-shell';

// Wed Aug 26 2026, 9:12 AM in New York.
const NOW = new Date('2026-08-26T13:12:00.000Z');

const UPCOMING_BOARD: MeetingListItem = {
  id: 11,
  title: 'September Board Meeting',
  meetingType: 'board',
  startsAt: '2026-09-03T22:30:00.000Z',
  endsAt: null,
  location: 'Clubhouse',
  agenda: null,
  agendaPublished: true,
  considersSpecialAssessment: false,
  considersUseRuleChange: false,
  noticePostedAt: null,
  minutesApprovedAt: null,
  deadlines: {
    noticePostBy: '2026-09-01T22:30:00.000Z',
    ownerVoteDocsBy: '2026-08-27T22:30:00.000Z',
    minutesPostBy: '2026-10-03T22:30:00.000Z',
  },
};

const UPCOMING_ANNUAL: MeetingListItem = {
  id: 12,
  title: 'Annual Meeting',
  meetingType: 'annual',
  startsAt: '2026-10-20T23:00:00.000Z',
  endsAt: '2026-10-21T01:00:00.000Z',
  location: 'Ballroom',
  agenda: null,
  agendaPublished: true,
  considersSpecialAssessment: false,
  considersUseRuleChange: false,
  noticePostedAt: null,
  minutesApprovedAt: null,
  deadlines: {
    noticePostBy: '2026-10-06T23:00:00.000Z',
    ownerVoteDocsBy: '2026-10-13T23:00:00.000Z',
    minutesPostBy: '2026-11-19T23:00:00.000Z',
  },
};

const PAST_OWED: MeetingListItem = {
  id: 13,
  title: 'August Board Meeting',
  meetingType: 'board',
  startsAt: '2026-08-12T22:30:00.000Z',
  endsAt: null,
  location: 'Clubhouse',
  agenda: null,
  agendaPublished: true,
  considersSpecialAssessment: false,
  considersUseRuleChange: false,
  noticePostedAt: '2026-08-10T14:00:00.000Z',
  minutesApprovedAt: null,
  deadlines: {
    noticePostBy: '2026-08-10T22:30:00.000Z',
    ownerVoteDocsBy: '2026-08-05T22:30:00.000Z',
    minutesPostBy: '2026-09-11T22:30:00.000Z',
  },
};

function renderShell(overrides: Partial<{ canWrite: boolean; communityType: 'condo_718' | 'apartment' }> = {}) {
  return render(
    <MeetingsPageShell
      communityId={3}
      userId="user-1"
      role="property_manager"
      timezone="America/New_York"
      communityType={overrides.communityType ?? 'condo_718'}
      canWrite={overrides.canWrite ?? true}
    />,
  );
}
// Tab switches write the URL with history.replaceState, which Next syncs into
// useSearchParams without a server render. Asserting router.replace is NOT
// called is the point: that call re-rendered the force-dynamic page.
const historyReplace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});


beforeEach(() => {
  historyReplace.mockClear();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  search = new URLSearchParams();
  meetingsData = [UPCOMING_BOARD, UPCOMING_ANNUAL, PAST_OWED];
  meetingsLoading = false;
  meetingsError = false;
  staleOnError = false;
  eventsData = [];
  routerReplace.mockReset();
  monthGridSpy.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('MeetingsPageShell — one switcher, one view at a time', () => {
  it('offers exactly Calendar, Schedule and Minutes, with Create Meeting in the toolbar for writers', () => {
    renderShell();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Calendar',
      'Schedule',
      'Minutes 1 owed',
    ]);
    expect(screen.getByRole('button', { name: 'Create Meeting' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Meetings & Calendar' })).toBeInTheDocument();
  });

  it('shows no Create Meeting to a reader', () => {
    renderShell({ canWrite: false });

    expect(screen.queryByRole('button', { name: 'Create Meeting' })).not.toBeInTheDocument();
  });

  it('mounts only the calendar on cold entry — no schedule table, no minutes list, no reminders card', () => {
    renderShell();

    expect(screen.getByText('Month Grid')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Calendar' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: /^Upcoming/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Minutes' })).not.toBeInTheDocument();
    // The prototype carries no reminders card; reminder timing lives in Settings.
    expect(screen.queryByText('Email Calendar Reminders')).not.toBeInTheDocument();
  });

  it('?view=schedule mounts the schedule and not the calendar', () => {
    search = new URLSearchParams('view=schedule');

    renderShell();

    expect(screen.getByRole('button', { name: /^Upcoming/ })).toBeInTheDocument();
    expect(screen.queryByText('Month Grid')).not.toBeInTheDocument();
    expect(monthGridSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
  });

  it('?view=minutes mounts the minutes list and not the calendar', () => {
    search = new URLSearchParams('view=minutes');

    renderShell();

    expect(screen.getByRole('heading', { name: 'Minutes' })).toBeInTheDocument();
    expect(screen.queryByText('Month Grid')).not.toBeInTheDocument();
  });

  it('an unknown ?view is the calendar', () => {
    search = new URLSearchParams('view=agenda');

    renderShell();

    expect(screen.getByText('Month Grid')).toBeInTheDocument();
  });

  it('switching views replaces the URL, keeps other params, and does not scroll', async () => {
    search = new URLSearchParams('foo=bar');
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('tab', { name: 'Schedule' }));

    // `replace`, not `push`: Back should leave the page, not walk every view.
    expect(historyReplace).toHaveBeenCalledWith(null, '', '/communities/3/meetings?foo=bar&view=schedule');
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('counts owed minutes on the Minutes tab, and drops the count when nothing is owed', () => {
    const { unmount } = renderShell();
    expect(screen.getByRole('tab', { name: /^Minutes/ })).toHaveTextContent('Minutes 1 owed');
    unmount();

    meetingsData = [UPCOMING_BOARD, { ...PAST_OWED, minutesApprovedAt: '2026-08-20T15:00:00.000Z' }];
    renderShell();
    expect(screen.getByRole('tab', { name: 'Minutes' })).toHaveTextContent(/^Minutes$/);
  });

  it('carries the next notice owed above every view, and Open shows that meeting', async () => {
    search = new URLSearchParams('view=minutes');
    const user = userEvent.setup();
    renderShell();

    const strip = screen.getByRole('region', { name: 'Next notice owed' });
    // The board meeting's 48-hour deadline (Sep 1) comes before the annual
    // meeting's 14-day one (Oct 6), so it is the one carried.
    expect(within(strip).getByText(/September Board Meeting/)).toBeInTheDocument();
    expect(within(strip).getByText(/Tue, Sep 1, 2026 · 6:30 PM/)).toBeInTheDocument();
    expect(within(strip).getByText(/days left/)).toBeInTheDocument();

    await user.click(within(strip).getByRole('button', { name: 'Open' }));

    expect(screen.getByText('Detail 11')).toBeInTheDocument();
  });

  it('gives a reader neither the next-notice strip nor the owed count (D4)', () => {
    search = new URLSearchParams('view=minutes');
    renderShell({ canWrite: false });

    expect(screen.queryByRole('region', { name: 'Next notice owed' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Minutes' })).toHaveTextContent(/^Minutes$/);
  });

  it('shows no strip when every upcoming notice is posted', () => {
    meetingsData = [
      { ...UPCOMING_BOARD, noticePostedAt: '2026-08-25T14:00:00.000Z' },
      { ...UPCOMING_ANNUAL, noticePostedAt: '2026-08-25T14:00:00.000Z' },
      PAST_OWED,
    ];

    renderShell();

    expect(screen.queryByRole('region', { name: 'Next notice owed' })).not.toBeInTheDocument();
  });
});

describe('MeetingsPageShell — ?meeting= from a /meetings/<id> link', () => {
  it('opens the linked meeting and drops the parameter, keeping the view', () => {
    search = new URLSearchParams('view=schedule&meeting=12');

    renderShell();

    expect(screen.getByText('Detail 12')).toBeInTheDocument();
    expect(routerReplace).toHaveBeenCalledWith('/communities/3/meetings?view=schedule', {
      scroll: false,
    });
  });

  it('opens a meeting linked on a soft navigation onto the already-mounted page', () => {
    const { rerender } = renderShell();
    expect(screen.queryByText(/^Detail /)).not.toBeInTheDocument();

    search = new URLSearchParams('meeting=11');
    rerender(
      <MeetingsPageShell
        communityId={3}
        userId="user-1"
        role="property_manager"
        timezone="America/New_York"
        communityType="condo_718"
        canWrite
      />,
    );

    expect(screen.getByText('Detail 11')).toBeInTheDocument();
    expect(routerReplace).toHaveBeenCalledWith('/communities/3/meetings', { scroll: false });
  });

  it.each(['abc', '0', '-2', '1.5'])('ignores a malformed id (%s) but still cleans the URL', (raw) => {
    search = new URLSearchParams(`meeting=${raw}`);

    renderShell();

    expect(screen.queryByText(/^Detail /)).not.toBeInTheDocument();
    expect(routerReplace).toHaveBeenCalledWith('/communities/3/meetings', { scroll: false });
  });

  it('leaves the URL alone when no meeting is linked', () => {
    renderShell();

    expect(routerReplace).not.toHaveBeenCalled();
  });
});

// ── Empty states (docs/design-system/patterns/empty-states.md §4.1 Meetings) ──

describe('MeetingsPageShell — first run and empty months', () => {
  it('a writer with no meetings at all gets the setup guide, slots per meeting type, no views', async () => {
    meetingsData = [];
    renderShell();
    expect(await screen.findByRole('heading', { level: 2, name: 'Run meetings residents can follow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Schedule: Board meeting' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Schedule: Annual meeting' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Calendar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create Meeting' })).toBeNull();
  });

  it('while the meeting count is loading, neither the guide nor the full page shows', () => {
    meetingsLoading = true;
    renderShell();
    expect(screen.queryByRole('button', { name: 'Create Meeting' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Calendar' })).toBeNull();
    expect(screen.queryByText(/^Nothing scheduled in /)).toBeNull();
  });

  it('a type slot opens the form on that type, and the type resets on close', async () => {
    meetingsData = [];
    renderShell();
    fireEvent.click(await screen.findByRole('button', { name: 'Schedule: Annual meeting' }));
    expect(screen.getByTestId('meeting-form').getAttribute('data-type')).toBe('annual');
    fireEvent.click(screen.getByRole('button', { name: 'Close form' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schedule a meeting' }));
    expect(screen.getByTestId('meeting-form').getAttribute('data-type')).toBe('board');
  });

  it('a reader with no meetings gets the calm waiting state', async () => {
    meetingsData = [];
    renderShell({ canWrite: false });
    expect(await screen.findByRole('heading', { level: 2, name: 'Meetings and their notices appear here' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Setup steps' })).toBeNull();
  });

  it('an empty month on a community with meetings is just an empty month, not the set-up nudge (F-11)', () => {
    renderShell();
    expect(screen.getByText(/^Nothing scheduled in /)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Run meetings residents can follow' })).toBeNull();
  });
});

// ── A failed read must not look like nothing is owed ──

describe('MeetingsPageShell — a failed meetings read', () => {
  it('tells a writer the notices and minutes owed could not be checked, and retries', () => {
    meetingsError = true;
    renderShell();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("We couldn't check notices and minutes owed");
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(refetchMeetings).toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Next notice owed' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Minutes' })).toHaveTextContent(/^Minutes$/);
  });

  it('does not show a reader a notices error they never had a strip for', () => {
    meetingsError = true;
    renderShell({ canWrite: false });

    expect(screen.queryByText(/couldn't check notices/)).not.toBeInTheDocument();
  });

  it('shows one alert, not two, on the Schedule and Minutes views', () => {
    meetingsError = true;
    search = new URLSearchParams('view=schedule');
    const { unmount } = renderShell();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    unmount();

    search = new URLSearchParams('view=minutes');
    renderShell();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('keeps stale meetings from drawing a strip or a count after a failed refetch', () => {
    meetingsError = true;
    staleOnError = true;
    renderShell();

    expect(screen.queryByRole('region', { name: 'Next notice owed' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Minutes' })).toHaveTextContent(/^Minutes$/);
  });
});

// ── Tabs: every trigger names a panel that exists ──

describe('MeetingsPageShell — the view tabs have real panels', () => {
  it.each(['calendar', 'schedule', 'minutes'])('on ?view=%s every tab controls a tabpanel it labels', (view) => {
    search = new URLSearchParams(`view=${view}`);
    renderShell();

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel, `no panel for the "${tab.textContent}" tab`).not.toBeNull();
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    }
  });

  it.each([
    ['calendar', /^Calendar/, () => screen.getByText('Month Grid')],
    ['schedule', /^Schedule/, () => screen.getByRole('button', { name: /^Upcoming/ })],
    // A regex: the tab's name carries the owed count.
    ['minutes', /^Minutes/, () => screen.getByRole('heading', { name: 'Minutes' })],
  ])('the %s view sits inside the selected tab’s panel', (view, name, content) => {
    search = new URLSearchParams(`view=${view}`);
    renderShell();

    expect(screen.getByRole('tabpanel', { name })).toContainElement(content());
  });

  it('a first run still shows the calendar when the month has other events', () => {
    meetingsData = [];
    // An assessment due date arrives through the same feed as meetings.
    eventsData = [
      {
        type: 'assessment_due',
        dueDate: '2026-08-31',
        assessmentTitle: 'Q3 assessment',
        assessmentId: 1,
        unitCount: 10,
        pendingCount: 2,
        totalAmountCents: 50_000,
      },
    ];
    renderShell();

    expect(screen.getByText('Month Grid')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('with no tab list (first run) there is no tabpanel either', async () => {
    meetingsData = [];
    renderShell();

    await screen.findByRole('heading', { level: 2, name: 'Run meetings residents can follow' });
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  });
});

describe('MeetingsPageShell — apartment community (no notice rule)', () => {
  it('the setup guide offers every meeting type with no notice groups and no Post the notice step', async () => {
    meetingsData = [];
    renderShell({ communityType: 'apartment' });
    expect(await screen.findByRole('heading', { level: 2, name: 'Run meetings residents can follow' })).toBeTruthy();
    for (const type of ['Board', 'Committee', 'Annual', 'Special', 'Budget']) {
      expect(screen.getByRole('button', { name: `Schedule: ${type} meeting` })).toBeTruthy();
    }
    expect(screen.queryByText(/notice/i)).toBeNull();
  });

  it('the condo guide keeps its notice groups (control)', async () => {
    meetingsData = [];
    renderShell();
    expect(await screen.findByRole('heading', { level: 2, name: 'Run meetings residents can follow' })).toBeTruthy();
    expect(screen.getAllByText(/48 hours’ notice/).length).toBeGreaterThan(0);
  });

  it('a resident with no meetings is not promised notices', async () => {
    meetingsData = [];
    renderShell({ communityType: 'apartment', canWrite: false });
    expect(await screen.findByRole('heading', { level: 2, name: 'Meetings appear here' })).toBeTruthy();
    expect(screen.queryByText(/its notice/)).toBeNull();
  });

  it('carries no next-notice strip for apartment meetings', () => {
    meetingsData = [UPCOMING_BOARD, UPCOMING_ANNUAL].map((m) => ({
      ...m,
      deadlines: { ...m.deadlines, noticePostBy: null, ownerVoteDocsBy: null },
    }));
    renderShell({ communityType: 'apartment' });
    expect(screen.queryByRole('region', { name: 'Next notice owed' })).not.toBeInTheDocument();
  });
});
