/**
 * What the meeting notice email may say about the law it is given under.
 *
 * The email used to cite §718.112 and a window read off the meeting type alone,
 * to every community. That told apartment residents a condo statute governed
 * them, told HOA members the wrong chapter, quoted 48 hours for a board meeting
 * that considers a special assessment (14 days), and claimed "at least … before"
 * for a meeting created inside its window.
 *
 * The lead time comes from `getNoticeLeadDays` and the on-time test from
 * `calculateNoticePostBy`, the same functions behind the meeting's post-by
 * deadline and the scheduling warning, so the email cannot disagree with them.
 */
import type { MeetingNoticeRule } from '@propertypro/email';
import type { CommunityType, MeetingNoticeFlags } from '@propertypro/shared';
import {
  calculateNoticePostBy,
  getNoticeLeadDays,
  type MeetingType,
} from '@/lib/utils/meeting-calculator';

/**
 * The subsection that sets this meeting's notice period.
 *
 * - Condominium (ch. 718): board and committee meetings §718.112(2)(c); unit
 *   owner meetings §718.112(2)(d); the budget meeting §718.112(2)(e).
 * - HOA (ch. 720): board meetings §720.303(2) (the budget is adopted at one);
 *   member meetings §720.306(5).
 *
 * A special-assessment or use-rule flag lengthens the window but does not move
 * the citation: those 14-day rules sit inside (2)(c) and §720.303(2)(c).
 */
export function meetingNoticeStatute(
  communityType: Exclude<CommunityType, 'apartment'>,
  meetingType: MeetingType,
): string {
  const ownerMeeting = meetingType === 'annual' || meetingType === 'special';
  if (communityType === 'hoa_720') {
    return ownerMeeting ? '§720.306(5)' : '§720.303(2)';
  }
  if (ownerMeeting) return '§718.112(2)(d)';
  return meetingType === 'budget' ? '§718.112(2)(e)' : '§718.112(2)(c)';
}

/**
 * `null` for a rental apartment community: neither chapter 718 nor 720 binds
 * it, so its email names no statute and claims no notice window.
 *
 * Mirrors `meetingNoticeRulesApply` (`@propertypro/shared`, PR #1647); switch to
 * it once that lands.
 */
export function buildMeetingNoticeEmailRule(params: {
  startsAt: Date;
  meetingType: MeetingType;
  communityType: CommunityType;
  flags: MeetingNoticeFlags;
  now: Date;
}): MeetingNoticeRule | null {
  const { startsAt, meetingType, communityType, flags, now } = params;
  if (communityType === 'apartment') return null;
  const postBy = calculateNoticePostBy(startsAt, meetingType, communityType, flags);
  return {
    statute: meetingNoticeStatute(communityType, meetingType),
    leadDays: getNoticeLeadDays(meetingType, communityType, flags),
    givenInTime: now.getTime() <= postBy.getTime(),
  };
}
