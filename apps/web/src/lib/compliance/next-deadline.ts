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
  isPostedLateRecord,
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
  | 'id'
  | 'title'
  | 'meetingType'
  | 'startsAt'
  | 'noticePostedAt'
  | 'considersSpecialAssessment'
  | 'considersUseRuleChange'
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
  for (const meeting of meetings) {
    if (meeting.noticePostedAt !== null) continue;
    if (meeting.startsAt.getTime() <= nowMs) continue;
    const { noticePostBy } = buildMeetingDeadlines(
      meeting.startsAt,
      meeting.meetingType as MeetingType,
      communityType,
      meeting,
    );
    // No notice rule (an apartment community): nothing is owed.
    if (noticePostBy === null) continue;
    const postByMs = new Date(noticePostBy).getTime();
    const item = {
      kind: 'meeting_notice' as const,
      id: meeting.id,
      title: `Post notice for ${meeting.title}`,
      dueAt: noticePostBy,
    };
    // Strictly past: a notice posted at its post-by is on time, so at that
    // instant the notice is still due, not overdue.
    if (postByMs < nowMs) {
      overdue.push({ ...item, state: 'overdue' });
    } else if (postByMs - nowMs <= SEVEN_DAYS_MS) {
      due.push({ ...item, state: 'due' });
    }
  }

  const found =
    pick(overdue, byDueThenTitleThenId) ?? pick(owedNow, byTitleThenId) ?? pick(due, byDueThenTitleThenId);
  if (found) return found;

  // Silent unless nothing is owed. "Nothing due" is a claim about every row, so
  // each one must be not applicable, satisfied, posted late (recorded, not owed:
  // owner decision 2026-12-08), or a statute clock still open beyond 7 days. A missing record with no clock (SIRS, meeting notices, a
  // fresh HOA checklist on product-default clocks) is owed with no date, and
  // needsAttention alone does not see it. Meeting-notice rows get no exemption:
  // a community that held no meeting in 12 months stays quiet, the safe side.
  const calm =
    checklist.length > 0 &&
    checklist.every(
      (row) =>
        row.status === 'not_applicable' ||
        row.status === 'satisfied' ||
        isPostedLateRecord(row) ||
        (row.clock?.basis === 'statute' && row.clock.state === 'open'),
    ) &&
    !checklist.some((row) => needsAttention(row, now));
  return calm ? NOTHING_DUE : QUIET;
}
