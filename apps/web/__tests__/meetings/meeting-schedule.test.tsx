/**
 * MeetingSchedule — the Schedule view: Upcoming / Past over one table whose
 * row title is the affordance, with the notice window and the derived status
 * beside each meeting (design prototype pp-meetings.js, `schedule`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeetingListItem } from '@/hooks/use-meetings';
import { MeetingSchedule } from '@/components/meetings/meeting-schedule';

// Wed Aug 26 2026, 9:12 AM in New York.
const NOW = new Date('2026-08-26T13:12:00.000Z');
const TZ = 'America/New_York';

const SEPTEMBER_BOARD: MeetingListItem = {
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

const ANNUAL: MeetingListItem = {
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
  noticePostedAt: '2026-08-20T14:00:00.000Z',
  minutesApprovedAt: null,
  deadlines: {
    noticePostBy: '2026-10-06T23:00:00.000Z',
    ownerVoteDocsBy: '2026-10-13T23:00:00.000Z',
    minutesPostBy: '2026-11-19T23:00:00.000Z',
  },
};

const AUGUST_BOARD: MeetingListItem = {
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

const JULY_BOARD: MeetingListItem = {
  ...AUGUST_BOARD,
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
const onCreateMeeting = vi.fn();
const onRetry = vi.fn();

function renderSchedule(
  overrides: Partial<React.ComponentProps<typeof MeetingSchedule>> = {},
) {
  return render(
    <MeetingSchedule
      meetings={[ANNUAL, AUGUST_BOARD, SEPTEMBER_BOARD, JULY_BOARD]}
      now={NOW}
      timeZone={TZ}
      isLoading={false}
      isError={false}
      onRetry={onRetry}
      canWrite
      tracksNotice
      onOpenMeeting={onOpenMeeting}
      onCreateMeeting={onCreateMeeting}
      {...overrides}
    />,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('MeetingSchedule', () => {
  it('opens on Upcoming, soonest first, with the type, notice window and status on every row', () => {
    renderSchedule();

    expect(screen.getByRole('button', { name: 'Upcoming 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Past 2' })).toHaveAttribute('aria-pressed', 'false');

    const rows = screen.getAllByRole('row').slice(1); // drop the header row
    expect(rows).toHaveLength(2);

    const first = within(rows[0]!);
    expect(first.getByRole('button', { name: 'September Board Meeting' })).toBeInTheDocument();
    expect(first.getByText('Board · Clubhouse')).toBeInTheDocument();
    expect(first.getByText('48 hours')).toBeInTheDocument();
    expect(first.getByText(/Due in 6 days/)).toBeInTheDocument();
    expect(first.queryByText('Scheduled')).not.toBeInTheDocument();
    expect(first.getByText(/post by Sep 1 · 6:30 PM/)).toBeInTheDocument();

    const second = within(rows[1]!);
    expect(second.getByRole('button', { name: 'Annual Meeting' })).toBeInTheDocument();
    expect(second.getByText('14 days')).toBeInTheDocument();
    expect(second.getByText(/posted Aug 20 · 10:00 AM/)).toBeInTheDocument();
    expect(second.getByText('Noticed Aug 20')).toBeInTheDocument();
  });

  it('shows a reader the meeting and when, without the notice window or status (D4)', async () => {
    const user = userEvent.setup();
    renderSchedule({ canWrite: false });

    expect(screen.queryByRole('columnheader', { name: 'Notice window' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'When' })).toBeInTheDocument();

    const [first] = screen.getAllByRole('row').slice(1);
    expect(within(first!).getByRole('button', { name: 'September Board Meeting' })).toBeInTheDocument();
    expect(screen.queryByText(/Due in/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Past 2' }));
    expect(screen.queryByText('Minutes due Sep 11')).not.toBeInTheDocument();
    expect(screen.queryByText(/late/)).not.toBeInTheDocument();
  });

  it('Past lists most recent first', async () => {
    const user = userEvent.setup();
    renderSchedule();

    await user.click(screen.getByRole('button', { name: 'Past 2' }));

    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('button').textContent)).toEqual([
      'August Board Meeting',
      'July Board Meeting',
    ]);
    expect(within(rows[0]!).getByText('Minutes due Sep 11')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Minutes posted')).toBeInTheDocument();
  });

  it('the row title opens that meeting', async () => {
    const user = userEvent.setup();
    renderSchedule();

    await user.click(screen.getByRole('button', { name: 'Annual Meeting' }));

    expect(onOpenMeeting).toHaveBeenCalledWith(12);
  });

  it('an empty Upcoming offers to schedule one — to writers only', () => {
    const { unmount } = renderSchedule({ meetings: [JULY_BOARD] });
    expect(screen.getByRole('button', { name: 'Schedule Meeting' })).toBeInTheDocument();
    unmount();

    renderSchedule({ meetings: [JULY_BOARD], canWrite: false });
    expect(screen.queryByRole('button', { name: 'Schedule Meeting' })).not.toBeInTheDocument();
  });

  it('shows a loading state, and an error with a retry', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSchedule({ meetings: [], isLoading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Loading meetings');
    unmount();

    renderSchedule({ meetings: [], isError: true });
    expect(screen.getByText("Couldn't load meetings")).toBeInTheDocument();
    // A failed read is not a zero: the range buttons carry no counts.
    expect(screen.getByRole('button', { name: 'Upcoming' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Past' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('MeetingSchedule — notice window as time left', () => {
  it('reads an unposted notice as a short chip on the statute basis', () => {
    const { container } = renderSchedule({ timeZone: 'America/Los_Angeles' });

    const [first] = screen.getAllByRole('row').slice(1);
    // 6 days out from Aug 26 to Sep 1, 3:30 PM Pacific.
    expect(within(first!).getByText(/Due in 6 days, .*3:30 PM/)).toBeInTheDocument();
    expect(container.querySelector('[data-basis="statute"]')).not.toBeNull();
  });

  it('a notice posted after its post-by reads Posted ... late, not the status', () => {
    const LATE: MeetingListItem = {
      ...SEPTEMBER_BOARD,
      noticePostedAt: '2026-08-26T12:00:00.000Z',
      deadlines: { ...SEPTEMBER_BOARD.deadlines, noticePostBy: '2026-08-26T06:00:00.000Z' },
    };
    renderSchedule({ meetings: [LATE] });

    const [row] = screen.getAllByRole('row').slice(1);
    expect(within(row!).getByText(/^Posted .* late$/)).toBeInTheDocument();
  });

  it('a notice posted in time keeps its posted words', () => {
    renderSchedule();

    const rows = screen.getAllByRole('row').slice(1);
    expect(within(rows[1]!).getByText(/posted Aug 20 · 10:00 AM/)).toBeInTheDocument();
  });
});

describe('MeetingSchedule — one urgency signal per row', () => {
  const PAST_UNPOSTED: MeetingListItem = { ...AUGUST_BOARD, noticePostedAt: null };

  it('a held meeting with no notice stamp reads neutral words, no chip', async () => {
    const user = userEvent.setup();
    const { container } = renderSchedule({ meetings: [PAST_UNPOSTED] });
    await user.click(screen.getByRole('button', { name: /Past/ }));

    const [row] = screen.getAllByRole('row').slice(1);
    // The wide column's words; the below-lg twin is pinned further down.
    const wide = within(row!)
      .getAllByText('No notice on record')
      .filter((element) => element.closest('.hidden') !== null);
    expect(wide).toHaveLength(1);
    expect(container.querySelector('[data-pips]')).toBeNull();
    expect(within(row!).queryByText(/over/)).not.toBeInTheDocument();
  });

  it('a held meeting whose notice went up late still reads Posted ... late', async () => {
    const user = userEvent.setup();
    renderSchedule({
      meetings: [
        { ...AUGUST_BOARD, noticePostedAt: '2026-08-11T12:00:00.000Z' },
      ],
    });
    await user.click(screen.getByRole('button', { name: /Past/ }));

    const [row] = screen.getAllByRole('row').slice(1);
    expect(within(row!).getByText(/^Posted .* late$/)).toBeInTheDocument();
  });

  it('an upcoming row 9 days out shows no amber Notice posts badge beside the chip', () => {
    const NINE: MeetingListItem = {
      ...SEPTEMBER_BOARD,
      startsAt: '2026-09-04T22:30:00.000Z',
      deadlines: { ...SEPTEMBER_BOARD.deadlines, noticePostBy: '2026-09-04T22:30:00.000Z' },
    };
    renderSchedule({ meetings: [NINE] });

    const [row] = screen.getAllByRole('row').slice(1);
    expect(within(row!).queryByText(/Notice posts/)).not.toBeInTheDocument();
    expect(within(row!).queryByText('Scheduled')).not.toBeInTheDocument();
    expect(within(row!).getByText(/Due in 9 days/)).toBeInTheDocument();
  });

  it('an upcoming notice posted late shows Posted ... late in the Status cell and no Noticed badge', () => {
    renderSchedule({
      meetings: [
        {
          ...SEPTEMBER_BOARD,
          noticePostedAt: '2026-08-26T12:00:00.000Z',
          deadlines: { ...SEPTEMBER_BOARD.deadlines, noticePostBy: '2026-08-26T06:00:00.000Z' },
        },
      ],
    });

    const [row] = screen.getAllByRole('row').slice(1);
    const cells = within(row!).getAllByRole('cell');
    const status = within(cells[cells.length - 1]!);
    expect(status.getByText(/^Posted .* late$/)).toBeInTheDocument();
    expect(within(row!).queryByText(/Noticed/)).not.toBeInTheDocument();
  });

  it('an upcoming notice posted on time reads the Noticed badge in the Status cell', () => {
    renderSchedule({ meetings: [ANNUAL] });

    const [row] = screen.getAllByRole('row').slice(1);
    const cells = within(row!).getAllByRole('cell');
    expect(within(cells[cells.length - 1]!).getByText('Noticed Aug 20')).toBeInTheDocument();
  });

  it('an upcoming unposted notice past its post-by reads critical and over in the Status cell', () => {
    const { container } = renderSchedule({
      meetings: [
        {
          ...SEPTEMBER_BOARD,
          deadlines: { ...SEPTEMBER_BOARD.deadlines, noticePostBy: '2026-08-26T06:00:00.000Z' },
        },
      ],
    });

    const [row] = screen.getAllByRole('row').slice(1);
    const cells = within(row!).getAllByRole('cell');
    const status = within(cells[cells.length - 1]!);
    expect(status.getByText(/h over$|d over$/)).toBeInTheDocument();
    expect(container.querySelectorAll('[data-pips] i.bg-status-danger')).toHaveLength(4);
  });
});

describe('MeetingSchedule — a held meeting’s late notice below lg', () => {
  // jsdom applies no CSS, so width visibility is read off the table's own
  // classes: below lg anything under a `hidden` ancestor is not drawn.
  const shownBelowLg = (element: Element) => element.closest('.hidden') === null;

  const LATE_STAMP = '2026-08-11T12:00:00.000Z'; // post-by was Aug 10, 6:30 PM
  const LATE_MINUTES_OWED: MeetingListItem = { ...AUGUST_BOARD, noticePostedAt: LATE_STAMP };
  const LATE_MINUTES_POSTED: MeetingListItem = {
    ...LATE_MINUTES_OWED,
    minutesApprovedAt: '2026-08-20T15:00:00.000Z',
  };

  async function pastRow(meeting: MeetingListItem, overrides: { canWrite?: boolean } = {}) {
    const user = userEvent.setup();
    renderSchedule({ meetings: [meeting], ...overrides });
    await user.click(screen.getByRole('button', { name: /^Past/ }));
    return screen.getAllByRole('row')[1]!;
  }

  it('with the minutes posted, says the notice was late, in the danger colour', async () => {
    const row = await pastRow(LATE_MINUTES_POSTED);

    const line = within(row).getByText(/^Notice posted .* late$/);
    expect(shownBelowLg(line)).toBe(true);
    // Gone once the Notice window column returns, so it is never drawn twice.
    expect(line).toHaveClass('lg:hidden', 'text-status-danger');
    // The same words as the wide column's chip, so the two cannot drift apart.
    const chip = within(row).getByText(/^Posted .* late$/);
    expect(line.textContent).toBe(`Notice p${chip.textContent!.slice(1)}`);
  });

  it('with minutes still owed, says it in plain words so the minutes badge is the one urgency signal', async () => {
    const row = await pastRow(LATE_MINUTES_OWED);

    const line = within(row).getByText(/^Notice posted .* late$/);
    expect(shownBelowLg(line)).toBe(true);
    expect(line).toHaveClass('lg:hidden', 'text-content-tertiary');
    expect(line).not.toHaveClass('text-status-danger');
    expect(within(row).getByText('Minutes due Sep 11')).toBeInTheDocument();
  });

  it('adds nothing for a notice posted in time', async () => {
    // JULY_BOARD inherits August's stamp, which is late for July: restamp it.
    const row = await pastRow({ ...JULY_BOARD, noticePostedAt: '2026-07-01T14:00:00.000Z' });

    expect(within(row).queryByText(/^Notice/, { selector: 'div' })).not.toBeInTheDocument();
  });

  const NEVER_POSTED: MeetingListItem = { ...AUGUST_BOARD, noticePostedAt: null };

  it('a held meeting with no notice stamp says so below lg too', async () => {
    const row = await pastRow(NEVER_POSTED);

    const lines = within(row).getAllByText('No notice on record').filter(shownBelowLg);
    expect(lines).toHaveLength(1);
    // Neutral, as in the wide column, and gone once that column returns.
    expect(lines[0]).toHaveClass('lg:hidden', 'text-content-tertiary');
  });

  it('an upcoming meeting not yet noticed does not read as having none on record', () => {
    renderSchedule({ meetings: [SEPTEMBER_BOARD] });

    expect(screen.queryByText('No notice on record')).not.toBeInTheDocument();
  });

  it('adds nothing for a reader with no notice stamp either (D4)', async () => {
    const row = await pastRow(NEVER_POSTED, { canWrite: false });

    expect(within(row).queryByText('No notice on record')).not.toBeInTheDocument();
  });

  it('adds nothing for a reader (D4)', async () => {
    const row = await pastRow(LATE_MINUTES_OWED, { canWrite: false });

    expect(within(row).queryByText(/late/)).not.toBeInTheDocument();
  });
});

describe('MeetingSchedule — apartment community (no notice rule)', () => {
  // The API sends a null notice deadline for an apartment community, and the
  // page passes tracksNotice={false}. Same meetings, notice stripped.
  const apartment = (m: MeetingListItem): MeetingListItem => ({
    ...m,
    noticePostedAt: null,
    deadlines: { ...m.deadlines, noticePostBy: null, ownerVoteDocsBy: null },
  });

  it('drops the Notice window column and reads an upcoming meeting as Scheduled', () => {
    renderSchedule({ tracksNotice: false, meetings: [SEPTEMBER_BOARD, AUGUST_BOARD].map(apartment) });

    expect(screen.queryByRole('columnheader', { name: 'Notice window' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    const row = within(screen.getAllByRole('row')[1]!);
    expect(row.getByRole('button', { name: 'September Board Meeting' })).toBeInTheDocument();
    expect(row.getByText('Scheduled')).toBeInTheDocument();
    expect(row.queryByText(/post by/)).not.toBeInTheDocument();
    expect(row.queryByText(/Due in/)).not.toBeInTheDocument();
  });

  it('says nothing about a missing notice on a held apartment meeting', async () => {
    const user = userEvent.setup();
    renderSchedule({ tracksNotice: false, meetings: [SEPTEMBER_BOARD, AUGUST_BOARD].map(apartment) });
    await user.click(screen.getByRole('button', { name: 'Past 1' }));

    const row = within(screen.getAllByRole('row')[1]!);
    expect(row.getByRole('button', { name: 'August Board Meeting' })).toBeInTheDocument();
    expect(row.queryByText('No notice on record')).not.toBeInTheDocument();
    // The minutes reminder is not a notice rule and stays.
    expect(row.getByText(/Minutes due/)).toBeInTheDocument();
  });
});
