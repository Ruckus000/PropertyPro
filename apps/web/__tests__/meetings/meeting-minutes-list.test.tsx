/**
 * MeetingMinutesList — the Minutes view: every past meeting, most recent
 * first, with whether its minutes are on the record and how long is left to
 * post them (design prototype pp-meetings.js, `minutesCard`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeetingListItem } from '@/hooks/use-meetings';
import { MeetingMinutesList } from '@/components/meetings/meeting-minutes-list';

// Wed Aug 26 2026, 9:12 AM in New York.
const NOW = new Date('2026-08-26T13:12:00.000Z');
const TZ = 'America/New_York';

const UPCOMING: MeetingListItem = {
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

const AUGUST_OWED: MeetingListItem = {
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

const JULY_PUBLISHED: MeetingListItem = {
  ...AUGUST_OWED,
  id: 14,
  title: 'July Board Meeting',
  startsAt: '2026-07-08T22:30:00.000Z',
  minutesApprovedAt: '2026-07-20T15:00:00.000Z',
  deadlines: {
    noticePostBy: '2026-07-06T22:30:00.000Z',
    ownerVoteDocsBy: '2026-07-01T22:30:00.000Z',
    minutesPostBy: '2026-08-07T22:30:00.000Z',
  },
};

const onOpenMeeting = vi.fn();
const onRetry = vi.fn();

function renderList(
  overrides: Partial<React.ComponentProps<typeof MeetingMinutesList>> = {},
) {
  return render(
    <MeetingMinutesList
      communityId={3}
      meetings={[JULY_PUBLISHED, UPCOMING, AUGUST_OWED]}
      now={NOW}
      timeZone={TZ}
      isLoading={false}
      isError={false}
      onRetry={onRetry}
      canWrite
      onOpenMeeting={onOpenMeeting}
      {...overrides}
    />,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('MeetingMinutesList', () => {
  it('lists past meetings most recent first, says what is owed, and offers to author the missing set', () => {
    renderList();

    expect(screen.getByRole('heading', { name: 'Minutes' })).toBeInTheDocument();
    expect(screen.getByText('1 set owed')).toBeInTheDocument();

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);

    const august = within(items[0]!);
    expect(august.getByRole('button', { name: 'Aug 12, 2026 · August Board Meeting' })).toBeInTheDocument();
    expect(august.getByText('No minutes on record')).toBeInTheDocument();
    // 16 days out: a short chip on the product-default basis, in place of the badge.
    expect(august.getByText(/16 days left/)).toBeInTheDocument();
    expect(august.queryByText('Aware')).not.toBeInTheDocument();
    expect(august.getByRole('link', { name: 'Author minutes' })).toHaveAttribute(
      'href',
      '/communities/3/meetings/13/minutes/author',
    );

    const july = within(items[1]!);
    expect(july.getByText('Posted Jul 20')).toBeInTheDocument();
    expect(july.getByText('Posted')).toBeInTheDocument();
    expect(july.queryByRole('link', { name: 'Author minutes' })).not.toBeInTheDocument();
  });

  it('shows a reader what is on the record, without the deadline tracking or authoring (D4)', () => {
    renderList({ meetings: [JULY_PUBLISHED, AUGUST_OWED], canWrite: false });

    expect(screen.queryByRole('link', { name: 'Author minutes' })).not.toBeInTheDocument();
    // No owed count, post-by date, escalation badge or counsel caveat.
    expect(screen.queryByText(/owed/)).not.toBeInTheDocument();
    expect(screen.queryByText('All posted')).not.toBeInTheDocument();
    expect(screen.queryByText(/post by/)).not.toBeInTheDocument();
    expect(screen.queryByText('Aware')).not.toBeInTheDocument();
    expect(screen.queryByText(/Post-by dates are a conservative internal reminder/)).not.toBeInTheDocument();

    const [august, july] = screen.getAllByRole('listitem');
    expect(within(august!).getByText('No minutes on record yet')).toBeInTheDocument();
    expect(within(july!).getByText('Posted Jul 20')).toBeInTheDocument();
    expect(within(july!).getByText('Posted')).toBeInTheDocument();
  });

  it('gives a writer the counsel caveat under the post-by dates', () => {
    renderList();

    expect(screen.getByText(/Post-by dates are a conservative internal reminder/)).toBeInTheDocument();
  });

  it('pluralises the owed count and reads All posted at zero', () => {
    const { unmount } = renderList({
      meetings: [AUGUST_OWED, { ...JULY_PUBLISHED, minutesApprovedAt: null }],
    });
    expect(screen.getByText('2 sets owed')).toBeInTheDocument();
    unmount();

    renderList({ meetings: [JULY_PUBLISHED] });
    expect(screen.getByText('All posted')).toBeInTheDocument();
  });

  it('the meeting name opens that meeting', async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(screen.getByRole('button', { name: 'Aug 12, 2026 · August Board Meeting' }));

    expect(onOpenMeeting).toHaveBeenCalledWith(13);
  });

  it('shows an empty state before any meeting has happened, a loading state, and an error with retry', async () => {
    const user = userEvent.setup();
    const { unmount } = renderList({ meetings: [UPCOMING] });
    expect(screen.getByText('No meeting has happened yet.')).toBeInTheDocument();
    unmount();

    const loading = renderList({ meetings: [], isLoading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Loading meetings');
    loading.unmount();

    renderList({ meetings: [], isError: true });
    expect(screen.getByText("Couldn't load meetings")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('MeetingMinutesList — a failed load', () => {
  it('draws no owed count and no All posted badge, with or without stale rows', () => {
    const empty = renderList({ meetings: [], isError: true });
    expect(screen.queryByText('All posted')).not.toBeInTheDocument();
    expect(screen.queryByText(/owed/)).not.toBeInTheDocument();
    empty.unmount();

    renderList({ isError: true });
    expect(screen.queryByText('All posted')).not.toBeInTheDocument();
    expect(screen.queryByText(/owed/)).not.toBeInTheDocument();
  });
});

describe('MeetingMinutesList — time left', () => {
  it('carries the product-default basis, never the statute one', () => {
    const { container } = renderList();

    expect(container.querySelector('[data-basis="product_default"]')).not.toBeNull();
    expect(container.querySelector('[data-basis="statute"]')).toBeNull();
  });

  it('reads owed minutes past their post-by as overdue', () => {
    const LATE: MeetingListItem = {
      ...AUGUST_OWED,
      deadlines: { ...AUGUST_OWED.deadlines, minutesPostBy: '2026-08-20T22:30:00.000Z' },
    };
    const { container } = renderList({ meetings: [LATE] });

    expect(screen.getByText(/overdue/i)).toBeInTheDocument();
    expect(container.querySelectorAll('[data-pips] i.bg-status-danger')).toHaveLength(4);
  });

  it('still tells a reader nothing about deadlines', () => {
    renderList({ canWrite: false });

    expect(screen.queryByText(/days left/)).not.toBeInTheDocument();
  });
});

