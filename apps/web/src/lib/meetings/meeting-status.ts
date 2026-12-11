/**
 * One derived reading of a meeting's compliance state.
 *
 * Read by the schedule table, the minutes list and the next-notice strip on
 * the meetings page (design prototype `pp-meetings.js`), so the three views
 * can never disagree about what a meeting owes.
 *
 * Inputs are exactly what `/api/v1/meetings` returns: the schema stamps
 * (`noticePostedAt`, `minutesApprovedAt`) and the deadlines the API derives.
 * No lead time is restated here — the notice window is read back off the
 * deadline the API computed, so a label cannot disagree with the deadline
 * shown beside it. Elapsed time is exact milliseconds, like every other
 * deadline in the app: no calendar arithmetic, no DST-shortened days.
 */
import type { EscalationTier } from '@propertypro/ui/tokens';
import { noticeShortfall } from '@/lib/compliance/notice-window';
import type { ChecklistClock } from '@/lib/utils/compliance-calculator';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How far ahead of its deadline a notice counts as "due soon". Ten days, from
 * the prototype: long enough that an owner meeting's 14-day notice gets a
 * warning before the week it is owed, short enough that a meeting scheduled
 * months out is not shouting.
 */
const NOTICE_PENDING_WINDOW_MS = 10 * DAY_MS;

export type MeetingStatusKey =
  | 'scheduled'
  | 'notice_pending'
  | 'notice_missed'
  | 'noticed'
  | 'minutes_owed'
  | 'minutes_published';

export interface MeetingStatusInput {
  startsAt: string;
  noticePostedAt: string | null;
  minutesApprovedAt: string | null;
  deadlines: {
    /** Null when no notice rule governs the community (apartments). */
    noticePostBy: string | null;
    minutesPostBy: string;
  };
}

export interface MeetingStatusDescription {
  status: MeetingStatusKey;
  /** A `STATUS_CONFIG` key, so `StatusBadge` paints icon + text + colour. */
  badge: 'completed' | 'pending' | 'overdue' | 'compliant' | 'due_soon' | 'draft';
  label: string;
}

function startsAtMs(meeting: MeetingStatusInput): number {
  return new Date(meeting.startsAt).getTime();
}

export function deriveMeetingStatus(meeting: MeetingStatusInput, now: Date): MeetingStatusKey {
  if (startsAtMs(meeting) < now.getTime()) {
    return meeting.minutesApprovedAt ? 'minutes_published' : 'minutes_owed';
  }
  // No notice rule, so nothing can be pending, missed or met. A stamp recorded
  // before the rule was lifted is not a compliance claim either.
  if (meeting.deadlines.noticePostBy === null) {
    return 'scheduled';
  }
  if (meeting.noticePostedAt) {
    return 'noticed';
  }
  const noticeBy = new Date(meeting.deadlines.noticePostBy);
  // A deadline landing exactly on `now` is not missed — the notice can still
  // post at that instant, which is what the statutory minimum permits.
  if (noticeShortfall(noticeBy, now)) {
    return 'notice_missed';
  }
  if (noticeBy.getTime() - now.getTime() <= NOTICE_PENDING_WINDOW_MS) {
    return 'notice_pending';
  }
  return 'scheduled';
}

/** `Sep 1` — the day, in the community's clock. */
export function formatShortDate(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
  });
}

/**
 * `Sat, Aug 29, 2026 · 6:30 PM` — weekday AND time, in the community's clock.
 *
 * These deadlines carry the meeting's clock time, so a date alone reads as
 * "any time that day" and invites posting hours late. The weekday matters too:
 * with no weekend rule a deadline can legitimately land on a Saturday, and a
 * manager needs to see that rather than discover it.
 */
export function formatDeadlineStamp(iso: string | Date, timeZone: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${day} · ${time}`;
}

/** The next thing this meeting owes, named — and the badge to paint it with. */
export function describeMeetingStatus(
  meeting: MeetingStatusInput,
  now: Date,
  timeZone: string,
): MeetingStatusDescription {
  const status = deriveMeetingStatus(meeting, now);
  switch (status) {
    case 'minutes_published':
      // "Posted", not "Approved": the stamp records the act the 30-day window
      // measures — putting approved minutes on the record. Board approval
      // happens at a later meeting and is not something the app witnesses.
      return { status, badge: 'completed', label: 'Minutes posted' };
    case 'minutes_owed': {
      const late = noticeShortfall(new Date(meeting.deadlines.minutesPostBy), now);
      return late
        ? { status, badge: 'overdue', label: `Minutes ${late.shortfallLabel} late` }
        : {
            status,
            badge: 'pending',
            label: `Minutes due ${formatShortDate(meeting.deadlines.minutesPostBy, timeZone)}`,
          };
    }
    case 'noticed': {
      // `noticed` is only derived when the stamp is present.
      const postedAt = meeting.noticePostedAt as string;
      // Posted is not the same as posted in time. A late notice painted as
      // `compliant` told a manager a 2-hour board notice was fine, while the
      // public transparency page (`metRequirement`) said it was not.
      // `noticed` is only derived when a deadline exists.
      const late = noticeShortfall(new Date(meeting.deadlines.noticePostBy as string), new Date(postedAt));
      return late
        ? { status, badge: 'overdue', label: `Noticed ${late.shortfallLabel} late` }
        : { status, badge: 'compliant', label: `Noticed ${formatShortDate(postedAt, timeZone)}` };
    }
    // Both are only derived when a deadline exists, like `noticed`.
    case 'notice_missed':
      return {
        status,
        badge: 'overdue',
        label: `Notice was due ${formatShortDate(meeting.deadlines.noticePostBy as string, timeZone)}`,
      };
    case 'notice_pending':
      return {
        status,
        badge: 'due_soon',
        label: `Notice posts ${formatShortDate(meeting.deadlines.noticePostBy as string, timeZone)}`,
      };
    case 'scheduled':
      return { status, badge: 'draft', label: 'Scheduled' };
  }
}

/**
 * `48 hours` or `14 days`, read back off the deadline the API derived rather
 * than recomputed from the meeting type — one source for the window. Null when
 * there is no deadline to read.
 */
export function noticeWindowLabel(meeting: MeetingStatusInput): string | null {
  if (meeting.deadlines.noticePostBy === null) return null;
  const leadMs = startsAtMs(meeting) - new Date(meeting.deadlines.noticePostBy).getTime();
  if (leadMs <= 2 * DAY_MS) {
    return '48 hours';
  }
  return `${Math.round(leadMs / DAY_MS)} days`;
}

/**
 * The compliance escalation for a deadline: calm (>30d) / aware (8–30d) /
 * urgent (1–7d) / critical (overdue) — `packages/ui/src/tokens/compliance.ts`.
 * Whole days, floored, so a deadline later today is still "urgent", not
 * "critical".
 */
export function deadlineEscalation(
  deadlineIso: string,
  now: Date,
): { variant: 'neutral' | 'warning' | 'danger'; label: string } {
  const daysUntil = Math.floor((new Date(deadlineIso).getTime() - now.getTime()) / DAY_MS);
  if (daysUntil < 0) {
    return { variant: 'danger', label: 'Critical' };
  }
  if (daysUntil <= 7) {
    return { variant: 'warning', label: 'Urgent' };
  }
  if (daysUntil <= 30) {
    return { variant: 'warning', label: 'Aware' };
  }
  return { variant: 'neutral', label: 'Calm' };
}

/** Whose rule a deadline comes from: the statute, a product default, or the governing documents. */
export type TimeLeftBasis = 'statute' | 'product_default' | 'governing-docs';

/** The three clock fields a time-left reading needs. */
export type TimeLeftClock = Pick<ChecklistClock, 'state' | 'deadline' | 'postedAt'>;

/**
 * Past due by the clock's own word, or by the instant when the fetched clock
 * still says `open` (a page left open past a deadline).
 */
export function isPastDue(clock: TimeLeftClock, now: Date): boolean {
  if (clock.state === 'overdue' || clock.state === 'out_of_window') return true;
  return (
    clock.state === 'open' && clock.deadline !== null && Date.parse(clock.deadline) <= now.getTime()
  );
}

/**
 * The one place a deadline's urgency level is decided. Reads the clock, never
 * a row's status: a record posted late keeps `overdue` status for a year while
 * its clock says `met_late`. `null` when nothing is owed.
 */
export function deadlineLevel(clock: TimeLeftClock, now: Date): EscalationTier | null {
  if (isPastDue(clock, now)) return 'critical';
  if (clock.state !== 'open' || clock.deadline === null) return null;
  return deadlineEscalation(clock.deadline, now).label.toLowerCase() as EscalationTier;
}

/**
 * Whether the time-left chip draws anything for this clock. The single
 * predicate behind `TimeLeft` and the row's words: keep them on it so a row
 * never loses its date to a chip that renders null. Whether a record posted
 * late is owed is `isPostedLateRecord` (`@propertypro/shared`), not this.
 */
export function timeLeftShows(clock: TimeLeftClock): boolean {
  switch (clock.state) {
    case 'out_of_window':
      return true;
    case 'met_late':
      return (
        clock.deadline !== null &&
        clock.postedAt !== null &&
        noticeShortfall(new Date(clock.deadline), new Date(clock.postedAt)) !== null
      );
    case 'open':
    case 'overdue':
      return clock.deadline !== null;
    default:
      return false;
  }
}

/** Whether the chip prints the deadline's date itself (open or overdue with a deadline). */
export function timeLeftPrintsDate(clock: TimeLeftClock): boolean {
  return (clock.state === 'open' || clock.state === 'overdue') && clock.deadline !== null;
}

/**
 * A meeting's notice as a clock: unposted is `open` (`overdue` once the post-by
 * passes); posted is `met_late` when it went up after the post-by, else `met`.
 */
export function meetingNoticeClock(
  input: { noticePostBy: string; noticePostedAt: string | null },
  now: Date,
): TimeLeftClock {
  const { noticePostBy, noticePostedAt } = input;
  let state: TimeLeftClock['state'];
  if (noticePostedAt === null) {
    state = Date.parse(noticePostBy) <= now.getTime() ? 'overdue' : 'open';
  } else {
    state =
      noticeShortfall(new Date(noticePostBy), new Date(noticePostedAt)) !== null ? 'met_late' : 'met';
  }
  return { state, deadline: noticePostBy, postedAt: noticePostedAt };
}

/** Upcoming soonest-first, past most-recent-first. */
export function splitSchedule<T extends MeetingStatusInput>(
  meetings: readonly T[],
  now: Date,
): { upcoming: T[]; past: T[] } {
  const nowMs = now.getTime();
  const upcoming = meetings
    .filter((meeting) => startsAtMs(meeting) >= nowMs)
    .sort((a, b) => startsAtMs(a) - startsAtMs(b));
  const past = meetings
    .filter((meeting) => startsAtMs(meeting) < nowMs)
    .sort((a, b) => startsAtMs(b) - startsAtMs(a));
  return { upcoming, past };
}

/** A meeting whose notice deadline exists. */
export type NoticeTrackedMeeting<T extends MeetingStatusInput> = T & {
  deadlines: T['deadlines'] & { noticePostBy: string };
};

function hasNoticeDeadline<T extends MeetingStatusInput>(meeting: T): meeting is NoticeTrackedMeeting<T> {
  return meeting.deadlines.noticePostBy !== null;
}

/**
 * The one piece of cross-view context worth carrying: the next notice owed.
 * `null` when nothing is — an "all clear" strip is clutter nobody needed. A
 * meeting with no notice deadline (an apartment's) never owes one.
 */
export function nextNoticeOwed<T extends MeetingStatusInput>(
  meetings: readonly T[],
  now: Date,
): NoticeTrackedMeeting<T> | null {
  const owed = splitSchedule(meetings, now)
    .upcoming.filter((meeting) => !meeting.noticePostedAt)
    .filter(hasNoticeDeadline)
    .sort(
      (a, b) =>
        new Date(a.deadlines.noticePostBy).getTime() - new Date(b.deadlines.noticePostBy).getTime(),
    );
  return owed[0] ?? null;
}

export function minutesOwedCount(meetings: readonly MeetingStatusInput[], now: Date): number {
  return splitSchedule(meetings, now).past.filter((meeting) => !meeting.minutesApprovedAt).length;
}
