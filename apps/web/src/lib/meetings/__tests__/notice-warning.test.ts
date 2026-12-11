import { describe, expect, it } from 'vitest';
import { NO_MEETING_NOTICE_FLAGS } from '@propertypro/shared';
import {
  ASSESSMENT_STATEMENT_WARNING_CODE,
  buildAssessmentStatementWarning,
  buildMeetingNoticeWarning,
  MEETING_NOTICE_WARNING_CODE,
} from '../notice-warning';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const NOW = new Date('2026-03-15T14:00:00.000Z');

function warn(startsAt: Date, meetingType: Parameters<typeof buildMeetingNoticeWarning>[0]['meetingType']) {
  return buildMeetingNoticeWarning({
    startsAt,
    meetingType,
    communityType: 'condo_718',
    flags: NO_MEETING_NOTICE_FLAGS,
    now: NOW,
  });
}

describe('buildMeetingNoticeWarning', () => {
  it('says nothing about a board meeting more than 48 hours out', () => {
    expect(warn(new Date(NOW.getTime() + 3 * DAY), 'board')).toBeNull();
  });

  it('says nothing about an owner meeting more than 14 days out', () => {
    expect(warn(new Date(NOW.getTime() + 15 * DAY), 'annual')).toBeNull();
  });

  it('warns when a board meeting is inside its 48-hour window', () => {
    const warning = warn(new Date(NOW.getTime() + 30 * HOUR), 'board');
    expect(warning?.code).toBe(MEETING_NOTICE_WARNING_CODE);
    expect(warning?.message).toContain('48-hour notice window');
    // 48h required, 30h available → the deadline passed 18 hours ago.
    expect(warning?.message).toContain('passed 18 hours ago');
  });

  it('warns when an owner meeting is inside its 14-day window', () => {
    const warning = warn(new Date(NOW.getTime() + 4 * DAY), 'annual');
    expect(warning?.message).toContain('14-day notice window');
    expect(warning?.message).toContain('passed 10 days ago');
  });

  it('applies the 48-hour window to committee and the 14-day window to special and budget', () => {
    // The lead time is read from `getNoticeLeadDays`, not restated here — this
    // asserts the routing, so a change to the statute in one place cannot leave
    // the warning quoting the other.
    const inTwentyFourHours = new Date(NOW.getTime() + 24 * HOUR);
    expect(warn(inTwentyFourHours, 'committee')?.message).toContain('48-hour');
    expect(warn(inTwentyFourHours, 'special')?.message).toContain('14-day');
    expect(warn(inTwentyFourHours, 'budget')?.message).toContain('14-day');
  });

  it('warns for a meeting already in the past', () => {
    expect(warn(new Date(NOW.getTime() - DAY), 'board')).not.toBeNull();
  });

  it('does not warn at the exact boundary — 48 hours out is compliant', () => {
    expect(warn(new Date(NOW.getTime() + 48 * HOUR), 'board')).toBeNull();
    // One second inside it is not.
    expect(warn(new Date(NOW.getTime() + 48 * HOUR - 1000), 'board')).not.toBeNull();
  });

  it('gives the same answer for an HOA as for a condo', () => {
    // `getNoticeLeadDays` ignores community type today. Asserted so that if it
    // ever branches, this test fails and forces the message to be revisited
    // rather than silently quoting a window that no longer applies.
    const startsAt = new Date(NOW.getTime() + 24 * HOUR);
    const condo = buildMeetingNoticeWarning({
      startsAt, meetingType: 'annual', communityType: 'condo_718', flags: NO_MEETING_NOTICE_FLAGS, now: NOW,
    });
    const hoa = buildMeetingNoticeWarning({
      startsAt, meetingType: 'annual', communityType: 'hoa_720', flags: NO_MEETING_NOTICE_FLAGS, now: NOW,
    });
    expect(hoa).toEqual(condo);
  });

  it('never blocks — it returns advice, and no code path throws', () => {
    expect(() => warn(new Date('nonsense'), 'board')).not.toThrow();
    expect(warn(new Date('nonsense'), 'board')).toBeNull();
  });
});

describe('buildMeetingNoticeWarning — flagged meetings', () => {
  it('warns about a 14-day window for a board meeting five days out that considers a special assessment', () => {
    const warning = buildMeetingNoticeWarning({
      startsAt: new Date(NOW.getTime() + 5 * DAY),
      meetingType: 'board',
      communityType: 'condo_718',
      flags: { considersSpecialAssessment: true, considersUseRuleChange: false },
      now: NOW,
    });
    expect(warning?.code).toBe(MEETING_NOTICE_WARNING_CODE);
    expect(warning?.message).toContain('14-day notice window');
    // The same meeting without the flag is comfortably outside its 48 hours.
    expect(warn(new Date(NOW.getTime() + 5 * DAY), 'board')).toBeNull();
  });
});

describe('buildAssessmentStatementWarning (§718.112(2)(c)3, §720.303(2)(c)2)', () => {
  it('warns when a special-assessment meeting has no agenda to carry the statement', () => {
    for (const agenda of [null, undefined, '', '   \n ']) {
      expect(buildAssessmentStatementWarning({ communityType: 'condo_718', considersSpecialAssessment: true, agenda })?.code).toBe(
        ASSESSMENT_STATEMENT_WARNING_CODE,
      );
    }
  });

  it('is silent with an agenda, or when no assessment is considered', () => {
    expect(
      buildAssessmentStatementWarning({ communityType: 'condo_718', considersSpecialAssessment: true, agenda: 'Roof assessment: $1,200 per unit' }),
    ).toBeNull();
    expect(buildAssessmentStatementWarning({ communityType: 'condo_718', considersSpecialAssessment: false, agenda: null })).toBeNull();
  });
});

describe('apartment communities owe no meeting notice', () => {
  // A rental apartment community is not a §718 condominium or §720 HOA, so no
  // notice rule governs its meetings. Each case pairs the apartment with the
  // same condo input as its control, so a pass cannot come from the input
  // simply being outside the window.
  const startsAt = new Date(NOW.getTime() + 2 * HOUR);
  const flags = { considersSpecialAssessment: true, considersUseRuleChange: false };

  it('gives no notice-window warning for an apartment meeting the condo rule would flag', () => {
    const args = { startsAt, meetingType: 'board' as const, flags, now: NOW };
    expect(buildMeetingNoticeWarning({ ...args, communityType: 'condo_718' })?.code).toBe(
      MEETING_NOTICE_WARNING_CODE,
    );
    expect(buildMeetingNoticeWarning({ ...args, communityType: 'apartment' })).toBeNull();
  });

  it('gives no assessment-statement warning for an apartment meeting with no agenda', () => {
    const args = { considersSpecialAssessment: true, agenda: null };
    expect(buildAssessmentStatementWarning({ ...args, communityType: 'hoa_720' })?.code).toBe(
      ASSESSMENT_STATEMENT_WARNING_CODE,
    );
    expect(buildAssessmentStatementWarning({ ...args, communityType: 'apartment' })).toBeNull();
  });
});
