import type { CommunityType, MeetingNoticeFlags } from '@propertypro/shared';
import {
  calculateMinutesPostingDeadline,
  calculateNoticePostBy,
  calculateOwnerVoteDocsDeadline,
  type MeetingType,
} from '@/lib/utils/meeting-calculator';
import { formatMeetingTitle } from '@/lib/utils/format-meeting-title';

export interface MeetingDeadlines {
  noticePostBy: string;
  ownerVoteDocsBy: string;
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
  return {
    noticePostBy: calculateNoticePostBy(startsAt, meetingType, communityType, flags).toISOString(),
    ownerVoteDocsBy: calculateOwnerVoteDocsDeadline(startsAt).toISOString(),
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
