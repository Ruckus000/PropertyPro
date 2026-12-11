import { meetingNoticeRulesApply, type CommunityType, type MeetingNoticeFlags } from '@propertypro/shared';
import {
  calculateMinutesPostingDeadline,
  calculateNoticePostBy,
  calculateOwnerVoteDocsDeadline,
  type MeetingType,
} from '@/lib/utils/meeting-calculator';
import { formatMeetingTitle } from '@/lib/utils/format-meeting-title';

export interface MeetingDeadlines {
  /**
   * Null when no notice rule governs the community (an apartment community:
   * `meetingNoticeRulesApply`). Null means "nothing is owed", so every reader
   * skips its notice tracking rather than inventing a deadline.
   */
  noticePostBy: string | null;
  /** Null for the same reason: the 7-day owner-meeting rule is §718/§720 too. */
  ownerVoteDocsBy: string | null;
  minutesPostBy: string;
}

export interface MeetingResponseRecord {
  [key: string]: unknown;
  id: number;
  title: string;
  meetingType: string;
  startsAt: Date;
  endsAt: Date | null;
  location: string;
  /**
   * Plain-text agenda. Optional on the record so a projection that predates
   * the column still type-checks; the serializer always emits it (null when
   * absent).
   */
  agenda?: string | null;
  /**
   * Whether the agenda shows on the public website. REQUIRED, with no default
   * anywhere downstream: a projection that forgot this column would otherwise
   * read every meeting as published, and the edit form's next save would
   * re-publish a withheld agenda.
   */
  agendaPublished: boolean;
  /**
   * Notice-rule flags. REQUIRED for the same reason: a projection that forgot
   * them would compute a 48-hour deadline for a meeting that owes 14 days.
   */
  considersSpecialAssessment: boolean;
  considersUseRuleChange: boolean;
  noticePostedAt: Date | null;
  minutesApprovedAt: Date | null;
}

export function buildMeetingDeadlines(
  startsAt: Date,
  meetingType: MeetingType,
  communityType: CommunityType,
  flags: MeetingNoticeFlags,
): MeetingDeadlines {
  const noticeRules = meetingNoticeRulesApply(communityType);
  return {
    noticePostBy: noticeRules
      ? calculateNoticePostBy(startsAt, meetingType, communityType, flags).toISOString()
      : null,
    ownerVoteDocsBy: noticeRules ? calculateOwnerVoteDocsDeadline(startsAt).toISOString() : null,
    minutesPostBy: calculateMinutesPostingDeadline(startsAt).toISOString(),
  };
}

export function serializeMeetingResponse(
  meeting: MeetingResponseRecord,
  communityType: CommunityType,
) {
  return {
    id: meeting.id,
    title: formatMeetingTitle(meeting.title),
    meetingType: meeting.meetingType,
    startsAt: meeting.startsAt.toISOString(),
    endsAt: meeting.endsAt?.toISOString() ?? null,
    location: meeting.location,
    agenda: meeting.agenda ?? null,
    agendaPublished: meeting.agendaPublished,
    considersSpecialAssessment: meeting.considersSpecialAssessment,
    considersUseRuleChange: meeting.considersUseRuleChange,
    noticePostedAt: meeting.noticePostedAt?.toISOString() ?? null,
    minutesApprovedAt: meeting.minutesApprovedAt?.toISOString() ?? null,
    deadlines: buildMeetingDeadlines(
      meeting.startsAt,
      meeting.meetingType as MeetingType,
      communityType,
      meeting,
    ),
  };
}
