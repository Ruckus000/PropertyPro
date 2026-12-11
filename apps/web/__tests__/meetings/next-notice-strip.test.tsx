/**
 * The next-notice strip's Post notice verb.
 *
 * The strip shipped without one because nothing in the app wrote
 * `notice_posted_at`. Now that the route does, the strip is where the verb
 * belongs — it is the one place that already names the meeting whose notice
 * is owed soonest.
 *
 * The confirmation is load-bearing, not ceremony. §718.112(2)(c) notice goes
 * on the property AND the website; the platform only witnesses the second, so
 * the stamp is a manager's attestation and the dialog has to say that before
 * a compliance claim appears on the association's public page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeetingListItem } from '@/hooks/use-meetings';
import type { NoticeTrackedMeeting } from '@/lib/meetings/meeting-status';

const { postNoticeMutate, toastSuccess, toastError } = vi.hoisted(() => ({
  postNoticeMutate: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/hooks/use-meetings', () => ({
  usePostMeetingNotice: () => ({ mutateAsync: postNoticeMutate, isPending: false }),
}));

vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));

import { NextNoticeStrip } from '@/components/meetings/next-notice-strip';

// Mon Sep 14 2026, 2:05 PM in New York.
const NOW = new Date('2026-09-14T18:05:00.000Z');
const TZ = 'America/New_York';

const MEETING: NoticeTrackedMeeting<MeetingListItem> = {
  id: 11,
  title: 'September Board Meeting',
  meetingType: 'board',
  startsAt: '2026-09-17T22:30:00.000Z',
  endsAt: null,
  location: 'Clubhouse',
  agenda: null,
  agendaPublished: true,
  considersSpecialAssessment: false,
  considersUseRuleChange: false,
  noticePostedAt: null,
  minutesApprovedAt: null,
  deadlines: {
    noticePostBy: '2026-09-15T22:30:00.000Z',
    ownerVoteDocsBy: '2026-09-10T22:30:00.000Z',
    minutesPostBy: '2026-10-17T22:30:00.000Z',
  },
};

const onOpen = vi.fn();

function renderStrip(overrides: Partial<React.ComponentProps<typeof NextNoticeStrip>> = {}) {
  return render(
    <NextNoticeStrip
      communityId={3}
      meeting={MEETING}
      now={NOW}
      timeZone={TZ}
      canWrite
      onOpen={onOpen}
      {...overrides}
    />,
  );
}

beforeEach(() => {
  postNoticeMutate.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('NextNoticeStrip — Post notice', () => {
  it('offers Post notice to a writer, alongside Open', () => {
    renderStrip();

    expect(screen.getByRole('button', { name: 'Post notice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });

  it('hides the verb from a reader', () => {
    renderStrip({ canWrite: false });

    expect(screen.queryByRole('button', { name: 'Post notice' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });

  it('asks the manager to confirm what they are attesting, naming both places', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    const dialog = await screen.findByRole('alertdialog');
    // The whole point of the confirmation: the platform cannot see the
    // property posting, so the manager states it.
    expect(within(dialog).getByText(/on the property and on the community website/i))
      .toBeInTheDocument();
    expect(within(dialog).getByText(/September Board Meeting/)).toBeInTheDocument();
    expect(postNoticeMutate).not.toHaveBeenCalled();
  });

  it('records the posting only after the manager confirms', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Post notice' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Record it as posted' }));

    await waitFor(() => expect(postNoticeMutate).toHaveBeenCalledWith(11));
    expect(toastSuccess).toHaveBeenCalled();
  });

  it('backing out of the dialog records nothing', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Post notice' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(postNoticeMutate).not.toHaveBeenCalled();
  });

  it('surfaces a failure instead of implying the notice was recorded', async () => {
    postNoticeMutate.mockRejectedValue(new Error('Meeting not found'));
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Post notice' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Record it as posted' }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('shows no verb once the notice is posted, because the strip is then gone', () => {
    // The shell only renders the strip for a meeting with no stamp
    // (`nextNoticeOwed`), so a posted meeting reaches this component only
    // through a stale render. Guard the verb anyway rather than offering a
    // second posting.
    renderStrip({ meeting: { ...MEETING, noticePostedAt: '2026-09-12T14:00:00.000Z' } });

    expect(screen.queryByRole('button', { name: 'Post notice' })).not.toBeInTheDocument();
  });
});

describe('NextNoticeStrip — time left', () => {
  it('reads an unposted notice 10 days out as days left, on the statute basis', () => {
    const { container } = renderStrip({
      meeting: {
        ...MEETING,
        startsAt: '2026-09-26T22:30:00.000Z',
        deadlines: { ...MEETING.deadlines, noticePostBy: '2026-09-24T18:05:00.000Z' },
      },
    });

    expect(screen.getByText(/days left/)).toBeInTheDocument();
    expect(container.querySelector('[data-basis="statute"]')).not.toBeNull();
    // One urgency signal: no second status badge beside the chip.
    expect(screen.queryByText(/Notice posts/)).not.toBeInTheDocument();
  });

  it('reads a notice past its post-by as overdue', () => {
    renderStrip({
      meeting: {
        ...MEETING,
        deadlines: { ...MEETING.deadlines, noticePostBy: '2026-09-13T18:05:00.000Z' },
      },
    });

    expect(screen.getByText(/overdue/i)).toBeInTheDocument();
  });

  it('keeps the meeting date in the community time zone', () => {
    renderStrip({ timeZone: 'America/Los_Angeles' });

    expect(screen.getByText(/meeting Sep 17, 2026, 3:30 PM/)).toBeInTheDocument();
  });

  it('prints the chip date in the community zone, not UTC or New York', () => {
    // 01:30Z on Sep 16 is Sep 15, 6:30 PM in Los Angeles: the day differs from UTC.
    renderStrip({
      timeZone: 'America/Los_Angeles',
      meeting: {
        ...MEETING,
        deadlines: { ...MEETING.deadlines, noticePostBy: '2026-09-16T01:30:00.000Z' },
      },
    });

    expect(screen.getByText(/Tue, Sep 15, 2026 · 6:30 PM/)).toBeInTheDocument();
  });

  it('leaves the attestation dialog text byte-identical', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Post notice' }));
    const dialog = await screen.findByRole('alertdialog');

    expect(within(dialog).getByText('Record this notice as posted?')).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      'You are stating that the notice and agenda for September Board Meeting are posted on the property and on the community website. PropertyPro records the date and who recorded it, and shows it on your public compliance page. It cannot check the property posting for you.',
    );
  });
});

