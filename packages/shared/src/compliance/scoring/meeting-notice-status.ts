/**
 * The meeting-notice checklist row, scored per meeting.
 *
 * `718_meeting_notices` / `720_meeting_notices` used to be satisfied by linking
 * any one document whose title matched `notice|agenda`, for twelve months. That
 * proved nothing about any meeting: creating a meeting, or recording its
 * notice, never touched the row, and an empty row was never overdue (audit
 * 2026-11-05, H-4).
 *
 * The statute is per meeting: each owner/member meeting's notice and agenda 14
 * days before it, each board meeting's 48 hours before (§718.111(12)(g)2.m–n,
 * §720.303(4)(b)1.l–m). So the row now reads the meetings themselves, from
 * `meetings.notice_posted_at` — the same column the transparency page reports.
 *
 * The same paragraphs require every document to be voted on, or listed on the
 * agenda, of an owner/member meeting on the website 7 days before it. A
 * document attached to such a meeting inside those 7 days (and before it
 * starts) is a miss on this row too. Attachments made after the meeting began
 * are its records, typically the minutes, and are not judged.
 *
 * Pure: meetings in, a summary and a status out. The loaders read the rows.
 */
import type { CommunityType } from '../../index';
import {
  calculateNoticePostBy,
  calculateOwnerVoteDocsDeadline,
  ownerMeetingDocumentsRuleApplies,
  type MeetingNoticeFlags,
  type MeetingType,
} from './meeting-deadlines';
import {
  calculateRollingWindowStart,
  SEVEN_DAYS_MS,
  type ComplianceStatus,
} from './clock';

/** The checklist rows this rule scores. */
export const MEETING_NOTICE_TEMPLATE_KEYS: ReadonlySet<string> = new Set([
  '718_meeting_notices',
  '720_meeting_notices',
]);

/** How far back a missed notice keeps counting: the row's rolling 12 months. */
export const MEETING_NOTICE_WINDOW_MONTHS = 12;

/** The fields one meeting contributes. */
export interface MeetingNoticeInput extends MeetingNoticeFlags {
  id: number;
  title: string;
  meetingType: string;
  startsAt: Date;
  noticePostedAt: Date | null;
  /** When each document was attached to the meeting (`meeting_documents.attached_at`). */
  documentsAttachedAt: readonly Date[];
}

export interface MeetingNoticeMiss {
  meetingId: number;
  title: string;
  startsAt: string;
  /**
   * The deadline that was missed: the notice's when the notice was late or
   * missing, else the 7-day documents deadline.
   */
  postBy: string;
  /** When the notice was recorded as posted; null when it never was. */
  noticePostedAt: string | null;
  /** The notice itself was missing or late (else only documents were late). */
  noticeMissed: boolean;
  /**
   * Documents attached after the 7-day documents deadline and before the
   * meeting. 0 when only the notice was missed, or the rule does not apply.
   */
  lateDocumentCount: number;
  /**
   * When the last late document was attached; null when none was. For a miss
   * on documents alone, this is when the meeting's postings were complete: it
   * is the "posted" time a late record reads from, as `noticePostedAt` is for
   * a late notice.
   */
  lastLateDocumentAt: string | null;
}

export interface MeetingNoticeUpcoming {
  meetingId: number;
  title: string;
  startsAt: string;
  postBy: string;
}

/** What the checklist row carries, so the UI can say which meeting it means. */
export interface MeetingNoticeSummary {
  windowMonths: number;
  /** Meetings in the window whose notice deadline has passed. */
  dueCount: number;
  /** Of those, notice recorded by its deadline and no document posted late. */
  onTimeCount: number;
  /** The rest, most recent meeting first. */
  missed: MeetingNoticeMiss[];
  /** The soonest upcoming meeting whose notice is not yet recorded. */
  nextDue: MeetingNoticeUpcoming | null;
}

/**
 * Summarize every meeting from 12 months ago onward.
 *
 * A meeting is DUE once its notice deadline has passed — every past meeting
 * is, and so is an upcoming one already inside its window. It is ON TIME when
 * a notice was recorded no later than that deadline. A late record and no
 * record are both misses: nothing shows the notice went up in time.
 */
export function summarizeMeetingNotices(
  meetings: readonly MeetingNoticeInput[],
  communityType: CommunityType,
  now: Date,
): MeetingNoticeSummary {
  const windowStart = calculateRollingWindowStart(now, MEETING_NOTICE_WINDOW_MONTHS).getTime();
  const nowMs = now.getTime();

  let dueCount = 0;
  let onTimeCount = 0;
  const missed: MeetingNoticeMiss[] = [];
  let nextDue: MeetingNoticeUpcoming | null = null;

  for (const meeting of meetings) {
    const startsAtMs = meeting.startsAt.getTime();
    if (!Number.isFinite(startsAtMs) || startsAtMs < windowStart) continue;

    const meetingType = meeting.meetingType as MeetingType;
    const postBy = calculateNoticePostBy(meeting.startsAt, meetingType, communityType, meeting);

    if (postBy.getTime() > nowMs) {
      // Not due yet. Already recorded is simply done early; otherwise it is a
      // candidate for the next deadline.
      if (meeting.noticePostedAt === null && (nextDue === null || postBy.getTime() < Date.parse(nextDue.postBy))) {
        nextDue = {
          meetingId: meeting.id,
          title: meeting.title,
          startsAt: meeting.startsAt.toISOString(),
          postBy: postBy.toISOString(),
        };
      }
      continue;
    }

    dueCount += 1;
    const noticeOnTime =
      meeting.noticePostedAt !== null && meeting.noticePostedAt.getTime() <= postBy.getTime();
    // The 7-day deadline always falls after the 14-day notice deadline, so a
    // document can only be late once the meeting is already due.
    const docsPostBy = calculateOwnerVoteDocsDeadline(meeting.startsAt);
    const lateDocuments = ownerMeetingDocumentsRuleApplies(meetingType)
      ? meeting.documentsAttachedAt.filter(
          (at) => at.getTime() > docsPostBy.getTime() && at.getTime() <= startsAtMs,
        )
      : [];
    const lateDocumentCount = lateDocuments.length;
    if (noticeOnTime && lateDocumentCount === 0) {
      onTimeCount += 1;
    } else {
      missed.push({
        meetingId: meeting.id,
        title: meeting.title,
        startsAt: meeting.startsAt.toISOString(),
        postBy: (noticeOnTime ? docsPostBy : postBy).toISOString(),
        noticePostedAt: meeting.noticePostedAt?.toISOString() ?? null,
        noticeMissed: !noticeOnTime,
        lateDocumentCount,
        lastLateDocumentAt:
          lateDocumentCount > 0
            ? new Date(Math.max(...lateDocuments.map((at) => at.getTime()))).toISOString()
            : null,
      });
    }
  }

  missed.sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return { windowMonths: MEETING_NOTICE_WINDOW_MONTHS, dueCount, onTimeCount, missed, nextDue };
}

/**
 * The row's status from its meetings, in precedence order:
 *
 * 1. A missed notice in the last 12 months → `overdue`, with the latest
 *    deadline that was missed: the latest with no notice on record, when there
 *    is one, else the latest posted late. It cannot be cured afterwards, so it
 *    stays in the score until the meeting ages out of the window.
 * 2. An upcoming notice due within 7 days and not yet recorded → `unsatisfied`,
 *    with that deadline, so it surfaces in "Action needed" like any other
 *    posting due soon. Further out, it does not lower the score: scheduling
 *    early must not read as a gap.
 * 3. At least one due meeting, every one on time → `satisfied`.
 * 4. No due meeting at all → `null`: the meetings say nothing yet, and the
 *    caller keeps the row's document-based status. An association that has not
 *    scheduled its meetings in the product is scored as before.
 */
export function meetingNoticeStatus(
  summary: MeetingNoticeSummary,
  now: Date,
): { status: ComplianceStatus; deadline: string | null } | null {
  const nextDeadline = summary.nextDue?.postBy ?? null;
  if (summary.missed.length > 0) {
    // The deadline that was missed, never the next one: callers render it as
    // "Nd overdue" and put it in the daily alert, so an overdue row carrying a
    // future post-by (or none) read as "due in 6d" / "No deadline".
    // A notice with none on record wins over one posted late: the row's clock
    // is read from the miss it names, and a late posting is recorded, not owed
    // (`isPostedLateRecord`). Naming the late one would hide the missing one.
    const unposted = summary.missed.filter((miss) => miss.noticePostedAt === null);
    const named = unposted.length > 0 ? unposted : summary.missed;
    const lastMissed = named.reduce((latest, miss) =>
      Date.parse(miss.postBy) > Date.parse(latest.postBy) ? miss : latest,
    );
    return { status: 'overdue', deadline: lastMissed.postBy };
  }
  if (nextDeadline !== null && Date.parse(nextDeadline) - now.getTime() <= SEVEN_DAYS_MS) {
    return { status: 'unsatisfied', deadline: nextDeadline };
  }
  if (summary.dueCount > 0) {
    return { status: 'satisfied', deadline: nextDeadline };
  }
  return null;
}
