/**
 * Fixture builders for the next-deadline tests. Checklist rows are produced by
 * `withDerivedStatus` from `@propertypro/shared`, so `status` and `clock` have
 * the shape the loaders really emit. The only hand-built part is the STORED
 * row going in (id, title, deadline, linked document id), which is what the
 * database holds.
 */
import {
  summarizeMeetingNotices,
  withDerivedStatus,
  type CommunityType,
  type LinkedDocumentState,
} from '@propertypro/shared';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';
import type { CalendarMeetingRecord } from '@/lib/services/calendar-data-service';

export const NOW = new Date('2026-11-02T15:00:00.000Z');
export const DAY_MS = 86_400_000;
export const inDays = (days: number): Date => new Date(NOW.getTime() + days * DAY_MS);

export interface RowOpts {
  id: number;
  title?: string;
  /** The stored setup deadline, in days from NOW (negative = past). */
  deadlineDays?: number | null;
  rollingMonths?: number;
  applicable?: boolean;
  /** A linked, posted document. */
  doc?: { receivedDays?: number | null; postedDays: number };
}

export function row(templateKey: string, opts: RowOpts): ChecklistItemData {
  const docs = new Map<number, LinkedDocumentState>();
  if (opts.doc) {
    docs.set(opts.id * 1000, {
      deletedAt: null,
      isDraft: false,
      postedAt: inDays(opts.doc.postedDays),
      receivedAt: opts.doc.receivedDays == null ? null : inDays(opts.doc.receivedDays),
    });
  }
  const stored = {
    id: opts.id,
    templateKey,
    title: opts.title ?? `Record ${opts.id}`,
    category: 'governing_documents',
    deadline: opts.deadlineDays == null ? null : inDays(opts.deadlineDays).toISOString(),
    rollingWindow: opts.rollingMonths ? { months: opts.rollingMonths } : null,
    isApplicable: opts.applicable ?? true,
    documentId: opts.doc ? opts.id * 1000 : null,
  };
  return withDerivedStatus(stored, docs, true, null, NOW) as unknown as ChecklistItemData;
}

/** A row exactly `ms` from NOW (the day helper cannot express 7 days + 1 ms). */
export function rowAtMs(templateKey: string, id: number, offsetMs: number): ChecklistItemData {
  const stored = {
    id,
    templateKey,
    title: `Record ${id}`,
    category: 'governing_documents',
    deadline: new Date(NOW.getTime() + offsetMs).toISOString(),
    rollingWindow: null,
    isApplicable: true,
    documentId: null,
  };
  return withDerivedStatus(stored, new Map(), true, null, NOW) as unknown as ChecklistItemData;
}

export type MeetingFixture = Pick<
  CalendarMeetingRecord,
  | 'id'
  | 'title'
  | 'meetingType'
  | 'startsAt'
  | 'noticePostedAt'
  | 'considersSpecialAssessment'
  | 'considersUseRuleChange'
>;

export function meeting(over: Partial<MeetingFixture> & { id: number }): MeetingFixture {
  return {
    title: `Meeting ${over.id}`,
    meetingType: 'board',
    startsAt: inDays(10),
    noticePostedAt: null,
    considersSpecialAssessment: false,
    considersUseRuleChange: false,
    ...over,
  };
}

/**
 * An owner meeting (14-day notice) whose post-by lands `postByDays` from NOW.
 * Owner meetings, because a board meeting's 2-day lead cannot be past its
 * post-by while still in the future by more than 2 days.
 */
export function ownerMeetingWithPostBy(id: number, postByDays: number): MeetingFixture {
  return meeting({ id, meetingType: 'annual', startsAt: inDays(postByDays + 14) });
}

/**
 * A `*_meeting_notices` row scored the way the loaders score it: from a past
 * meeting whose notice was never recorded, so `withDerivedStatus` gives it the
 * overdue clock it really has (status overdue, clock overdue, deadline = the
 * missed post-by), with no stored setup deadline.
 */
export function missedNoticeRow(
  id: number,
  templateKey = '718_meeting_notices',
  communityType: CommunityType = 'condo_718',
): ChecklistItemData {
  const past: MeetingFixture = meeting({ id: 900 + id, meetingType: 'board', startsAt: inDays(-40) });
  const notices = summarizeMeetingNotices([{ ...past, documentsAttachedAt: [] }], communityType, NOW);
  const stored = {
    id,
    templateKey,
    title: `Record ${id}`,
    category: 'meeting_records',
    deadline: null,
    rollingWindow: null,
    isApplicable: true,
    documentId: null,
  };
  return withDerivedStatus(stored, new Map(), true, { notices, minutes: null }, NOW) as unknown as ChecklistItemData;
}

/** A board meeting (48-hour notice) starting `hours` from NOW. */
export function boardMeetingInHours(id: number, hours: number): MeetingFixture {
  return meeting({ id, meetingType: 'board', startsAt: new Date(NOW.getTime() + hours * 3_600_000) });
}
