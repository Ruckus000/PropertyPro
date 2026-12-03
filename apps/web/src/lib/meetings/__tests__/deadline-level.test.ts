/**
 * deadlineLevel / isPastDue / meetingNoticeClock: the one place a deadline's
 * urgency is decided, read from a clock and never from a row's status.
 */
import { describe, expect, it } from 'vitest';
import {
  deadlineLevel,
  isPastDue,
  meetingNoticeClock,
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
