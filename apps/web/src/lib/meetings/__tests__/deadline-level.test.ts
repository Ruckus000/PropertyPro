/**
 * deadlineLevel / isPastDue / meetingNoticeClock: the one place a deadline's
 * urgency is decided, read from a clock and never from a row's status.
 */
import { describe, expect, it } from 'vitest';
import {
  deadlineLevel,
  isPastDue,
  meetingNoticeClock,
  timeLeftPrintsDate,
  timeLeftShows,
  type TimeLeftClock,
} from '@/lib/meetings/meeting-status';

const NOW = new Date('2026-11-02T15:00:00.000Z');
const DAY_MS = 86_400_000;
const at = (ms: number): string => new Date(NOW.getTime() + ms).toISOString();
const inDays = (d: number): string => at(d * DAY_MS);

const open = (deadline: string | null): TimeLeftClock => ({
  state: 'open',
  deadline,
  postedAt: null,
});

describe('deadlineLevel', () => {
  it('grades an open clock by how far off its deadline is', () => {
    expect(deadlineLevel(open(inDays(5)), NOW)).toBe('urgent');
    expect(deadlineLevel(open(inDays(20)), NOW)).toBe('aware');
    expect(deadlineLevel(open(inDays(40)), NOW)).toBe('calm');
  });

  it('treats an open clock whose deadline has passed as critical and past due', () => {
    const stale = open(at(-60_000));
    expect(deadlineLevel(stale, NOW)).toBe('critical');
    expect(isPastDue(stale, NOW)).toBe(true);
  });

  it('is null when nothing is owed', () => {
    for (const state of ['met', 'met_late', 'no_clock', 'not_applicable'] as const) {
      expect(deadlineLevel({ state, deadline: inDays(-3), postedAt: inDays(-1) }, NOW)).toBeNull();
    }
    expect(deadlineLevel(open(null), NOW)).toBeNull();
  });

  it('grades out_of_window and overdue as critical', () => {
    expect(deadlineLevel({ state: 'out_of_window', deadline: null, postedAt: null }, NOW)).toBe(
      'critical',
    );
    expect(deadlineLevel({ state: 'overdue', deadline: inDays(-2), postedAt: null }, NOW)).toBe(
      'critical',
    );
  });
});

describe('meetingNoticeClock', () => {
  it('is open before the post-by moment', () => {
    const clock = meetingNoticeClock({ noticePostBy: inDays(3), noticePostedAt: null }, NOW);
    expect(clock).toEqual({ state: 'open', deadline: inDays(3), postedAt: null });
  });

  it('is overdue once an unposted notice passes its post-by', () => {
    const clock = meetingNoticeClock({ noticePostBy: inDays(-1), noticePostedAt: null }, NOW);
    expect(clock.state).toBe('overdue');
  });

  it('is met_late when posted after the post-by, met when posted before', () => {
    const late = meetingNoticeClock(
      { noticePostBy: inDays(-5), noticePostedAt: inDays(-3) },
      NOW,
    );
    expect(late).toEqual({ state: 'met_late', deadline: inDays(-5), postedAt: inDays(-3) });
    const onTime = meetingNoticeClock(
      { noticePostBy: inDays(-5), noticePostedAt: inDays(-7) },
      NOW,
    );
    expect(onTime.state).toBe('met');
  });
});

describe('timeLeftShows / timeLeftPrintsDate', () => {
  const clock = (state: TimeLeftClock['state'], deadline: string | null, postedAt: string | null = null): TimeLeftClock => ({
    state,
    deadline,
    postedAt,
  });
  const late = clock('met_late', inDays(-10), inDays(-7));

  it('open and overdue show and print the date only with a deadline', () => {
    for (const state of ['open', 'overdue'] as const) {
      expect(timeLeftShows(clock(state, inDays(2)))).toBe(true);
      expect(timeLeftPrintsDate(clock(state, inDays(2)))).toBe(true);
      expect(timeLeftShows(clock(state, null))).toBe(false);
      expect(timeLeftPrintsDate(clock(state, null))).toBe(false);
    }
  });

  it('met_late shows only with a deadline, a posted time and a real shortfall, and never prints a date', () => {
    expect(timeLeftShows(late)).toBe(true);
    expect(timeLeftPrintsDate(late)).toBe(false);
    expect(timeLeftShows(clock('met_late', inDays(-10), null))).toBe(false);
    expect(timeLeftShows(clock('met_late', null, inDays(-7)))).toBe(false);
    // posted before the deadline: no shortfall
    expect(timeLeftShows(clock('met_late', inDays(-5), inDays(-7)))).toBe(false);
  });

  it('out_of_window shows without a date; met and others show nothing', () => {
    expect(timeLeftShows(clock('out_of_window', null))).toBe(true);
    expect(timeLeftPrintsDate(clock('out_of_window', inDays(1)))).toBe(false);
    expect(timeLeftShows(clock('met', inDays(1), inDays(-1)))).toBe(false);
    expect(timeLeftPrintsDate(clock('met', inDays(1)))).toBe(false);
  });
});
