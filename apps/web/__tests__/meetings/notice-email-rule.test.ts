/**
 * Which statute, lead time and timeliness the meeting notice email may state.
 */
import { describe, expect, it } from 'vitest';
import { NO_MEETING_NOTICE_FLAGS } from '@propertypro/shared';
import {
  buildMeetingNoticeEmailRule,
  meetingNoticeStatute,
} from '../../src/lib/meetings/notice-email-rule';

const STARTS_AT = new Date('2026-04-20T19:00:00.000Z');

describe('meetingNoticeStatute', () => {
  it.each([
    ['condo_718', 'board', '§718.112(2)(c)'],
    ['condo_718', 'committee', '§718.112(2)(c)'],
    ['condo_718', 'budget', '§718.112(2)(e)'],
    ['condo_718', 'annual', '§718.112(2)(d)'],
    ['condo_718', 'special', '§718.112(2)(d)'],
    ['hoa_720', 'board', '§720.303(2)'],
    ['hoa_720', 'committee', '§720.303(2)'],
    ['hoa_720', 'budget', '§720.303(2)'],
    ['hoa_720', 'annual', '§720.306(5)'],
    ['hoa_720', 'special', '§720.306(5)'],
  ] as const)('%s %s meeting → %s', (communityType, meetingType, statute) => {
    expect(meetingNoticeStatute(communityType, meetingType)).toBe(statute);
  });
});

describe('buildMeetingNoticeEmailRule', () => {
  it('apartment: null, whatever the meeting', () => {
    expect(
      buildMeetingNoticeEmailRule({
        startsAt: STARTS_AT,
        meetingType: 'annual',
        communityType: 'apartment',
        flags: { considersSpecialAssessment: true, considersUseRuleChange: true },
        now: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ).toBeNull();
  });

  it('a board meeting that considers a use-rule change needs 14 days, not 48 hours', () => {
    const rule = buildMeetingNoticeEmailRule({
      startsAt: STARTS_AT,
      meetingType: 'board',
      communityType: 'condo_718',
      flags: { ...NO_MEETING_NOTICE_FLAGS, considersUseRuleChange: true },
      now: new Date('2026-04-01T00:00:00.000Z'),
    });
    expect(rule).toEqual({ statute: '§718.112(2)(c)', leadDays: 14, givenInTime: true });
  });

  it('given in time up to the post-by instant, and not one millisecond after', () => {
    const postBy = new Date('2026-04-06T19:00:00.000Z'); // 14 days before STARTS_AT
    const at = (now: Date) =>
      buildMeetingNoticeEmailRule({
        startsAt: STARTS_AT,
        meetingType: 'annual',
        communityType: 'hoa_720',
        flags: NO_MEETING_NOTICE_FLAGS,
        now,
      })?.givenInTime;
    expect(at(postBy)).toBe(true);
    expect(at(new Date(postBy.getTime() + 1))).toBe(false);
  });
});
