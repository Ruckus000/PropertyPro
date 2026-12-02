/**
 * The top bar's "Next deadline": the one statutory deadline a manager or board
 * owner most needs to see. Spec: docs/superpowers/specs/2026-11-30-shell-design.md §9.2.
 *
 * Pure. No clock, no I/O; `now` is an argument and the inputs are never
 * mutated. Types only from modules that load `@propertypro/db`.
 *
 * Every candidate has basis `statute`. A row's `clock.state` decides, never its
 * `status`: a record posted late keeps status `overdue` for 12 months with
 * nothing left to do. The `*_meeting_notices` rows are never candidates (one
 * missed notice keeps them overdue for 12 months, and upcoming notices come
 * from the meetings themselves).
 */
import {
  MEETING_NOTICE_TEMPLATE_KEYS,
  SEVEN_DAYS_MS,
  type CommunityType,
} from '@propertypro/shared';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';
import { buildMeetingDeadlines } from '@/lib/meetings/meeting-response';
import type { CalendarMeetingRecord } from '@/lib/services/calendar-data-service';
import { needsAttention } from '@/lib/utils/compliance-calculator';
import type { MeetingType } from '@/lib/utils/meeting-calculator';

export interface NextDeadlineItem {
  kind: 'record' | 'meeting_notice';
  id: number;
  title: string;
  state: 'overdue' | 'owed_now' | 'due';
  dueAt: string | null;
}

export type NextDeadline =
  | { state: 'item'; more: number; item: NextDeadlineItem }
  | { state: 'nothing_due'; more: 0; item: null }
  | { state: 'quiet'; more: 0; item: null };

type MeetingInput = Pick<
  CalendarMeetingRecord,
  'id' | 'title' | 'meetingType' | 'startsAt' | 'noticePostedAt'
>;

const QUIET: NextDeadline = { state: 'quiet', more: 0, item: null };
const NOTHING_DUE: NextDeadline = { state: 'nothing_due', more: 0, item: null };

function byTitleThenId(a: NextDeadlineItem, b: NextDeadlineItem): number {
  return a.title.localeCompare(b.title) || a.id - b.id;
}

function byDueThenTitleThenId(a: NextDeadlineItem, b: NextDeadlineItem): number {
  const aMs = a.dueAt === null ? Infinity : new Date(a.dueAt).getTime();
  const bMs = b.dueAt === null ? Infinity : new Date(b.dueAt).getTime();
  return aMs - bMs || byTitleThenId(a, b);
}

function pick(items: NextDeadlineItem[], order: typeof byTitleThenId): NextDeadline | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort(order);
  return { state: 'item', more: sorted.length - 1, item: sorted[0]! };
}

export function findNextStatutoryDeadline(args: {
  checklist: ChecklistItemData[];
  meetings: MeetingInput[];
  communityType: CommunityType;
  now: Date;
}): NextDeadline {
  const { checklist, meetings, communityType, now } = args;
  const nowMs = now.getTime();

  const overdue: NextDeadlineItem[] = [];
  const owedNow: NextDeadlineItem[] = [];
  const due: NextDeadlineItem[] = [];

  for (const row of checklist) {
    const clock = row.clock;
    if (!clock || clock.basis !== 'statute') continue;
    if (MEETING_NOTICE_TEMPLATE_KEYS.has(row.templateKey)) continue;
    const base = { kind: 'record' as const, id: row.id, title: row.title };
    if (clock.state === 'overdue') {
      overdue.push({ ...base, state: 'overdue', dueAt: clock.deadline });
    } else if (clock.state === 'out_of_window') {
      owedNow.push({ ...base, state: 'owed_now', dueAt: null });
    } else if (clock.state === 'open' && clock.deadline) {
      const untilMs = new Date(clock.deadline).getTime() - nowMs;
      // An open clock is never behind `now`, so this is the 7-day bound alone.
      if (untilMs <= SEVEN_DAYS_MS) due.push({ ...base, state: 'due', dueAt: clock.deadline });
    }
  }

  // A meeting that has not started and has no posted notice owes one.
  let meetingPastPostBy = false;
  for (const meeting of meetings) {
    if (meeting.noticePostedAt !== null) continue;
    if (meeting.startsAt.getTime() <= nowMs) continue;
    const { noticePostBy } = buildMeetingDeadlines(
      meeting.startsAt,
      meeting.meetingType as MeetingType,
      communityType,
    );
    const postByMs = new Date(noticePostBy).getTime();
    const item = {
      kind: 'meeting_notice' as const,
      id: meeting.id,
      title: `Post notice for ${meeting.title}`,
      dueAt: noticePostBy,
    };
    if (postByMs <= nowMs) {
      meetingPastPostBy = true;
      overdue.push({ ...item, state: 'overdue' });
    } else if (postByMs - nowMs <= SEVEN_DAYS_MS) {
      due.push({ ...item, state: 'due' });
    }
  }

  const found =
    pick(overdue, byDueThenTitleThenId) ?? pick(owedNow, byTitleThenId) ?? pick(due, byDueThenTitleThenId);
  if (found) return found;

  const calm =
    checklist.length > 0 &&
    !meetingPastPostBy &&
    !checklist.some((row) => needsAttention(row, now));
  return calm ? NOTHING_DUE : QUIET;
}
