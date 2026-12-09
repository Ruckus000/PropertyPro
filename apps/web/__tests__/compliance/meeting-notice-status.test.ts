/**
 * The meeting-notice checklist row, scored per meeting (audit 2026-11-05, H-4).
 *
 * Before: any one document titled "notice" or "agenda" satisfied the row for a
 * year, and an empty row was never overdue. After: each meeting in the past 12
 * months counts, from `meetings.notice_posted_at`.
 */
import { describe, expect, it } from 'vitest';
import {
  meetingNoticeStatus,
  summarizeMeetingNotices,
  type MeetingNoticeInput,
} from '@/lib/compliance/meeting-notice-status';
import { withDerivedStatus } from '@/lib/compliance/derive-checklist-status';

const NOW = new Date('2026-11-21T15:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function meeting(over: Partial<MeetingNoticeInput> & { startsAt: Date }): MeetingNoticeInput {
  return {
    id: 1,
    title: 'Annual Meeting',
    meetingType: 'annual',
    noticePostedAt: null,
    considersSpecialAssessment: false,
    considersUseRuleChange: false,
    documentsAttachedAt: [],
    ...over,
  };
}

const daysFromNow = (d: number) => new Date(NOW.getTime() + d * DAY);

describe('summarizeMeetingNotices', () => {
  it('counts an owner meeting noticed 14 days ahead as on time', () => {
    const startsAt = daysFromNow(-30);
    const summary = summarizeMeetingNotices(
      [meeting({ startsAt, noticePostedAt: new Date(startsAt.getTime() - 14 * DAY) })],
      'condo_718',
      NOW,
    );
    expect(summary).toMatchObject({ dueCount: 1, onTimeCount: 1, missed: [], nextDue: null });
  });

  it('counts an owner meeting noticed 13 days ahead as missed, with the post-by it missed', () => {
    const startsAt = daysFromNow(-30);
    const postedAt = new Date(startsAt.getTime() - 13 * DAY);
    const summary = summarizeMeetingNotices([meeting({ startsAt, noticePostedAt: postedAt })], 'condo_718', NOW);
    expect(summary.onTimeCount).toBe(0);
    expect(summary.missed).toEqual([
      {
        meetingId: 1,
        title: 'Annual Meeting',
        startsAt: startsAt.toISOString(),
        postBy: new Date(startsAt.getTime() - 14 * DAY).toISOString(),
        noticePostedAt: postedAt.toISOString(),
        noticeMissed: true,
        lateDocumentCount: 0,
        lastLateDocumentAt: null,
      },
    ]);
  });

  it('gives a board meeting 48 hours, not 14 days', () => {
    const startsAt = daysFromNow(-10);
    const summary = summarizeMeetingNotices(
      [meeting({ meetingType: 'board', startsAt, noticePostedAt: new Date(startsAt.getTime() - 48 * HOUR) })],
      'hoa_720',
      NOW,
    );
    expect(summary).toMatchObject({ dueCount: 1, onTimeCount: 1 });
  });

  it('counts a past meeting with no recorded notice as missed', () => {
    const summary = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(-3) })], 'condo_718', NOW);
    expect(summary.missed).toHaveLength(1);
    expect(summary.missed[0]?.noticePostedAt).toBeNull();
  });

  it('ignores meetings older than 12 months', () => {
    const summary = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(-400) })], 'condo_718', NOW);
    expect(summary).toMatchObject({ dueCount: 0, missed: [] });
  });

  it('counts an upcoming meeting already inside its window, unposted, as missed', () => {
    const summary = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(10) })], 'condo_718', NOW);
    expect(summary).toMatchObject({ dueCount: 1, onTimeCount: 0 });
    expect(summary.missed).toHaveLength(1);
  });

  it('names the soonest unposted upcoming notice as nextDue, and does not score it', () => {
    const summary = summarizeMeetingNotices(
      [
        meeting({ id: 1, startsAt: daysFromNow(40) }),
        meeting({ id: 2, meetingType: 'board', startsAt: daysFromNow(5) }),
      ],
      'condo_718',
      NOW,
    );
    expect(summary.dueCount).toBe(0);
    expect(summary.nextDue).toMatchObject({ meetingId: 2, postBy: daysFromNow(3).toISOString() });
  });
});

describe('meetingNoticeStatus', () => {
  const onTime = meeting({ startsAt: daysFromNow(-30), noticePostedAt: daysFromNow(-45) });

  it('is overdue when any notice was missed', () => {
    const summary = summarizeMeetingNotices([onTime, meeting({ id: 2, startsAt: daysFromNow(-2) })], 'condo_718', NOW);
    expect(meetingNoticeStatus(summary, NOW)?.status).toBe('overdue');
  });

  // The row's deadline drives "N days overdue" on the Compliance page and the date
  // in the daily alert email. An overdue row must carry a deadline that has
  // passed — the missed one — never the next meeting's future post-by.
  it('carries the most recent missed deadline when overdue, not the next upcoming one', () => {
    const summary = summarizeMeetingNotices(
      [
        onTime,
        meeting({ id: 2, startsAt: daysFromNow(-60) }),
        meeting({ id: 3, meetingType: 'board', startsAt: daysFromNow(-5) }),
        meeting({ id: 4, startsAt: daysFromNow(30) }),
      ],
      'condo_718',
      NOW,
    );
    expect(summary.nextDue?.postBy).toBe(daysFromNow(16).toISOString());
    expect(meetingNoticeStatus(summary, NOW)).toEqual({
      status: 'overdue',
      deadline: daysFromNow(-7).toISOString(),
    });
  });

  it('picks the latest missed deadline, not the latest missed meeting', () => {
    // The annual meeting is later (day -4) but its 14-day deadline (day -18)
    // is earlier than the board meeting's 48-hour one (day -7).
    const summary = summarizeMeetingNotices(
      [
        meeting({ id: 2, startsAt: daysFromNow(-4) }),
        meeting({ id: 3, meetingType: 'board', startsAt: daysFromNow(-5) }),
      ],
      'condo_718',
      NOW,
    );
    expect(summary.missed[0]?.meetingId).toBe(2);
    expect(meetingNoticeStatus(summary, NOW)?.deadline).toBe(daysFromNow(-7).toISOString());
  });

  it('keeps a missed deadline when overdue and nothing is coming up', () => {
    const summary = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(-20) })], 'condo_718', NOW);
    expect(summary.nextDue).toBeNull();
    expect(meetingNoticeStatus(summary, NOW)).toEqual({
      status: 'overdue',
      deadline: daysFromNow(-34).toISOString(),
    });
  });

  it('is unsatisfied, with the deadline, when the next notice is due within 7 days', () => {
    const summary = summarizeMeetingNotices(
      [onTime, meeting({ id: 2, meetingType: 'board', startsAt: daysFromNow(6) })],
      'condo_718',
      NOW,
    );
    expect(meetingNoticeStatus(summary, NOW)).toEqual({
      status: 'unsatisfied',
      deadline: daysFromNow(4).toISOString(),
    });
  });

  it('is satisfied when every due notice was on time and the next is more than 7 days off', () => {
    const summary = summarizeMeetingNotices([onTime, meeting({ id: 2, startsAt: daysFromNow(40) })], 'condo_718', NOW);
    expect(meetingNoticeStatus(summary, NOW)?.status).toBe('satisfied');
  });

  it('says nothing when no notice has come due', () => {
    const summary = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(40) })], 'condo_718', NOW);
    expect(meetingNoticeStatus(summary, NOW)).toBeNull();
  });
});

describe('withDerivedStatus on a meeting-notice row', () => {
  const linkedRow = {
    templateKey: '718_meeting_notices',
    isApplicable: true,
    documentId: 9,
    documentPostedAt: daysFromNow(-20).toISOString(),
    deadline: null,
    rollingWindow: { months: 12 },
  };
  const docs = new Map([[9, { deletedAt: null, isDraft: false }]]);
  const missed = summarizeMeetingNotices([meeting({ startsAt: daysFromNow(-3) })], 'condo_718', NOW);

  it('a linked "notice" document no longer satisfies the row once a meeting missed its notice', () => {
    // Control: without meetings, the document still satisfies it.
    expect(withDerivedStatus(linkedRow, docs, true, null, NOW)['status']).toBe('satisfied');
    const derived = withDerivedStatus(linkedRow, docs, true, { notices: missed, minutes: null }, NOW);
    expect(derived['status']).toBe('overdue');
    expect(derived['meetingNotices']).toBe(missed);
  });

  it('leaves every other row alone', () => {
    const other = { ...linkedRow, templateKey: '718_budget' };
    const derived = withDerivedStatus(other, docs, true, { notices: missed, minutes: null }, NOW);
    expect(derived['status']).toBe('satisfied');
    expect(derived).not.toHaveProperty('meetingNotices');
  });

  it('does not override "doesn\'t apply" or a community below the size threshold', () => {
    expect(withDerivedStatus({ ...linkedRow, isApplicable: false }, docs, true, { notices: missed, minutes: null }, NOW)['status']).toBe(
      'not_applicable',
    );
    expect(withDerivedStatus(linkedRow, docs, false, { notices: missed, minutes: null }, NOW)['status']).toBe('satisfied');
  });

  it('keeps the document status when no meeting notice has come due', () => {
    const quiet = summarizeMeetingNotices([], 'condo_718', NOW);
    expect(withDerivedStatus(linkedRow, docs, true, { notices: quiet, minutes: null }, NOW)['status']).toBe('satisfied');
  });
});

/**
 * A notice posted late is recorded, not owed (owner decision 2026-12-08). The
 * row's clock is read from the miss it names, so naming a late one when an
 * earlier meeting has no notice at all would drop a missing notice from every
 * count of what is owed.
 */
describe('a missing notice is never hidden behind one posted late', () => {
  const docs = new Map([[9, { deletedAt: null, isDraft: false }]]);
  const row = {
    templateKey: '718_meeting_notices',
    isApplicable: true,
    documentId: 9,
    documentPostedAt: daysFromNow(-20).toISOString(),
    deadline: null,
    rollingWindow: { months: 12 },
  };
  // Board meeting 10 days ago, no notice; board meeting 3 days ago, noticed 1 hour before it.
  const unposted = meeting({ id: 2, meetingType: 'board', startsAt: daysFromNow(-10) });
  const late = meeting({ id: 3, meetingType: 'board', startsAt: daysFromNow(-3), noticePostedAt: new Date(daysFromNow(-3).getTime() - HOUR) });

  it('names the latest notice with none on record, though a later one went up late', () => {
    const summary = summarizeMeetingNotices([unposted, late], 'condo_718', NOW);
    expect(meetingNoticeStatus(summary, NOW)).toEqual({ status: 'overdue', deadline: daysFromNow(-12).toISOString() });
    const derived = withDerivedStatus(row, docs, true, { notices: summary, minutes: null }, NOW);
    expect(derived['clock']).toMatchObject({ state: 'overdue', deadline: daysFromNow(-12).toISOString(), postedAt: null });
  });

  it('names the late one, as posted late, when every missed notice did go up', () => {
    const summary = summarizeMeetingNotices([late], 'condo_718', NOW);
    const derived = withDerivedStatus(row, docs, true, { notices: summary, minutes: null }, NOW);
    expect(derived['status']).toBe('overdue');
    expect(derived['clock']).toMatchObject({ state: 'met_late', deadline: daysFromNow(-5).toISOString() });
  });
});

// Audit 2026-11-05, H-4 remainder: the 14-day flags and the 7-day documents rule.
describe('summarizeMeetingNotices — special assessments, use rules and owner-vote documents', () => {
  const at = (meetingStart: Date, daysBefore: number) => new Date(meetingStart.getTime() - daysBefore * DAY);

  it('misses a board meeting that considers a special assessment, noticed only 48 hours ahead', () => {
    const startsAt = daysFromNow(-10);
    const summary = summarizeMeetingNotices(
      [meeting({ meetingType: 'board', startsAt, considersSpecialAssessment: true, noticePostedAt: new Date(startsAt.getTime() - 48 * HOUR) })],
      'condo_718',
      NOW,
    );
    expect(summary.missed).toHaveLength(1);
    expect(summary.missed[0]).toMatchObject({ noticeMissed: true, postBy: at(startsAt, 14).toISOString() });
  });

  it('misses an HOA board meeting that considers a use-rule change, noticed 48 hours ahead', () => {
    const startsAt = daysFromNow(-10);
    const summary = summarizeMeetingNotices(
      [meeting({ meetingType: 'board', startsAt, considersUseRuleChange: true, noticePostedAt: new Date(startsAt.getTime() - 48 * HOUR) })],
      'hoa_720',
      NOW,
    );
    expect(summary.onTimeCount).toBe(0);
    expect(summary.missed[0]?.noticeMissed).toBe(true);
  });

  it('counts a flagged board meeting noticed 14 days ahead as on time', () => {
    const startsAt = daysFromNow(-10);
    const summary = summarizeMeetingNotices(
      [meeting({ meetingType: 'board', startsAt, considersSpecialAssessment: true, noticePostedAt: at(startsAt, 14) })],
      'condo_718',
      NOW,
    );
    expect(summary).toMatchObject({ dueCount: 1, onTimeCount: 1, missed: [] });
  });

  it('misses an owner meeting with a document attached less than 7 days before it', () => {
    const startsAt = daysFromNow(-2);
    const summary = summarizeMeetingNotices(
      [meeting({ startsAt, noticePostedAt: at(startsAt, 15), documentsAttachedAt: [at(startsAt, 10), at(startsAt, 3)] })],
      'condo_718',
      NOW,
    );
    expect(summary.onTimeCount).toBe(0);
    expect(summary.missed).toEqual([
      {
        meetingId: 1,
        title: 'Annual Meeting',
        startsAt: startsAt.toISOString(),
        postBy: at(startsAt, 7).toISOString(),
        noticePostedAt: at(startsAt, 15).toISOString(),
        noticeMissed: false,
        lateDocumentCount: 1,
        lastLateDocumentAt: at(startsAt, 3).toISOString(),
      },
    ]);
    // The row is overdue from the documents deadline that was missed.
    expect(meetingNoticeStatus(summary, NOW)).toEqual({ status: 'overdue', deadline: at(startsAt, 7).toISOString() });
  });

  // Late documents are posted late: recorded, not owed. The clock must read
  // from the last late attachment, not from the notice (on time, so before the
  // deadline it would be explaining).
  it('clocks a documents-only miss as posted late at the last late attachment', () => {
    const startsAt = daysFromNow(-2);
    const summary = summarizeMeetingNotices(
      [meeting({ startsAt, noticePostedAt: at(startsAt, 20), documentsAttachedAt: [at(startsAt, 5), at(startsAt, 4)] })],
      'condo_718',
      NOW,
    );
    const row = {
      templateKey: '718_meeting_notices',
      isApplicable: true,
      documentId: null,
      documentPostedAt: null,
      deadline: null,
      rollingWindow: { months: 12 },
    };
    const derived = withDerivedStatus(row, new Map(), true, { notices: summary, minutes: null }, NOW);
    expect(derived['status']).toBe('overdue');
    expect(derived['clock']).toMatchObject({
      state: 'met_late',
      deadline: at(startsAt, 7).toISOString(),
      postedAt: at(startsAt, 4).toISOString(),
    });
  });

  it('accepts documents attached exactly 7 days before, and ignores those attached after the meeting began', () => {
    const startsAt = daysFromNow(-2);
    const summary = summarizeMeetingNotices(
      [meeting({ startsAt, noticePostedAt: at(startsAt, 15), documentsAttachedAt: [at(startsAt, 7), new Date(startsAt.getTime() + HOUR)] })],
      'condo_718',
      NOW,
    );
    expect(summary).toMatchObject({ dueCount: 1, onTimeCount: 1, missed: [] });
  });

  it('does not apply the 7-day rule to board or budget meetings', () => {
    const startsAt = daysFromNow(-2);
    const summary = summarizeMeetingNotices(
      [
        meeting({ id: 1, meetingType: 'board', startsAt, noticePostedAt: at(startsAt, 3), documentsAttachedAt: [at(startsAt, 1)] }),
        meeting({ id: 2, meetingType: 'budget', startsAt, noticePostedAt: at(startsAt, 15), documentsAttachedAt: [at(startsAt, 1)] }),
      ],
      'condo_718',
      NOW,
    );
    expect(summary).toMatchObject({ dueCount: 2, onTimeCount: 2, missed: [] });
  });

  it('reports the notice deadline, and the late documents, when both were missed', () => {
    const startsAt = daysFromNow(-2);
    const summary = summarizeMeetingNotices(
      [meeting({ startsAt, noticePostedAt: null, documentsAttachedAt: [at(startsAt, 2), at(startsAt, 1)] })],
      'hoa_720',
      NOW,
    );
    expect(summary.missed[0]).toMatchObject({
      postBy: at(startsAt, 14).toISOString(),
      noticeMissed: true,
      lateDocumentCount: 2,
    });
  });
});
