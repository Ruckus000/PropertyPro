import { EmailLayout } from '../components/email-layout';
import { ActionRow, CategoryMark, DataRows, FinePrint, Headline, MultilineText, Strong } from '../components/email-blocks';
import type { BaseEmailProps } from '../types';

/** The Florida notice rule a meeting notice is given under. */
export interface MeetingNoticeRule {
  /** The subsection that sets the notice period, e.g. `§718.112(2)(c)`. */
  statute: string;
  /** Required lead time in days, from `getNoticeLeadDays`; 2 means 48 hours. */
  leadDays: number;
  /** Whether this notice went out at least `leadDays` before the meeting. */
  givenInTime: boolean;
}

export interface MeetingNoticeEmailProps extends BaseEmailProps {
  recipientName: string;
  meetingTitle: string;
  meetingDate: string;
  meetingTime: string;
  location: string;
  agendaUrl?: string;
  meetingType: 'board' | 'owner' | 'special';
  /**
   * `null` where no notice statute governs the community (a rental apartment
   * community). Required, so a caller has to decide rather than inherit a condo
   * citation by default.
   */
  noticeRule: MeetingNoticeRule | null;
}

const MEETING_TYPE_LABEL: Record<MeetingNoticeEmailProps['meetingType'], string> = {
  board: 'Board meeting',
  owner: 'Owner meeting',
  special: 'Special meeting',
};

function formatNoticeWindow(leadDays: number): string {
  return leadDays === 2 ? '48 hours' : `${leadDays} days`;
}

/**
 * Layout A7 · Meeting notice — serve a legally sufficient notice a person will
 * actually read. The notice fields are the hero. Where a statute governs, the
 * fine print names it and its window; it claims the window was met only when
 * it was. Where none governs, the email is a plain meeting notice with no legal
 * framing.
 */
export function MeetingNoticeEmail({
  branding,
  previewText,
  recipientName,
  meetingTitle,
  meetingDate,
  meetingTime,
  location,
  agendaUrl,
  meetingType,
  noticeRule,
}: MeetingNoticeEmailProps) {
  const typeLabel = MEETING_TYPE_LABEL[meetingType];
  const noticeWindow = noticeRule ? formatNoticeWindow(noticeRule.leadDays) : null;

  return (
    <EmailLayout
      branding={branding}
      previewText={previewText ?? `Meeting notice: ${meetingTitle} on ${meetingDate}`}
      mastheadContext={noticeRule ? 'Official meeting notice' : 'Meeting notice'}
      mastheadChip={{ label: typeLabel, tone: 'coral' }}
    >
      <CategoryMark
        icon="calendar-coral"
        label={noticeRule ? `Meeting notice · ${noticeRule.statute}` : 'Meeting notice'}
        tone="coral"
      />
      <Headline
        lede={
          <>
            Hi {recipientName} — this is {noticeRule ? 'an official notice' : 'a notice'} for the following meeting
            at <Strong>{branding.communityName}</Strong>.
          </>
        }
      >
        {meetingTitle}
      </Headline>
      <DataRows
        variant="panel"
        rows={[
          { label: 'Type', value: typeLabel },
          { label: 'Date', value: meetingDate },
          { label: 'Time', value: meetingTime },
          { label: 'Location', value: <MultilineText text={location} /> },
        ]}
      />
      {agendaUrl && <ActionRow href={agendaUrl} label="View meeting agenda" />}
      {noticeRule && (
        <FinePrint>
          {noticeRule.givenInTime
            ? `Per Florida Statute ${noticeRule.statute}, this notice is provided at least ${noticeWindow} before the meeting as required by law.`
            : `Florida Statute ${noticeRule.statute} sets the notice period for this meeting at ${noticeWindow}.`}
        </FinePrint>
      )}
    </EmailLayout>
  );
}
