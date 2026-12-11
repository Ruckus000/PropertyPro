import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import type { TransparencyMeetingNotice } from '@/lib/services/transparency-service';
import { formatInCommunityTimezone } from '@/lib/utils/format-date';

interface Props {
  meetings: TransparencyMeetingNotice[];
  timezone: string;
}

function statusFor(value: boolean | null): { kind: StatusGlyphKind; label: string } {
  if (value == null) return { kind: 'not-started', label: 'Not recorded' };
  return value
    ? { kind: 'done', label: 'Requirement met' }
    : { kind: 'overdue', label: 'Requirement missed' };
}

function formatLeadTime(value: number | null, required: number): string {
  if (value == null) {
    return `Not recorded (min ${required}h)`;
  }

  return `${value}h (min ${required}h)`;
}

export function MeetingNoticeTable({ meetings, timezone }: Props) {
  return (
    <Section aria-labelledby="transparency-meetings">
      <SectionHeader
        id="transparency-meetings"
        title="Meeting Compliance Records"
        description="Meeting notice history, last 12 months tracked in PropertyPro"
      />
      <div className="px-4 py-3">
        {meetings.length === 0 ? (
          <p className="text-sm text-content-secondary">
            No meeting notices have been recorded in PropertyPro for the last 12 months.
          </p>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="min-w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-content-tertiary">
                  <tr>
                    <th className="pb-2">Meeting</th>
                    <th className="pb-2">Type</th>
                    <th className="pb-2">Notice Posted</th>
                    <th className="pb-2">Lead Time</th>
                    <th className="pb-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge-subtle text-content-secondary">
                  {meetings.map((meeting) => (
                    <tr key={meeting.id}>
                      <td className="py-3 pr-3">
                        <p className="font-medium text-content">{meeting.title}</p>
                        <p className="text-xs text-content-tertiary">Starts: {formatInCommunityTimezone(meeting.startsAt, timezone)}</p>
                      </td>
                      <td className="py-3 pr-3 capitalize">{meeting.meetingType}</td>
                      <td className="py-3 pr-3">
                        {meeting.noticePostedAt ? formatInCommunityTimezone(meeting.noticePostedAt, timezone) : 'Not recorded'}
                      </td>
                      <td className="py-3 pr-3">{formatLeadTime(meeting.leadTimeHours, meeting.requiredLeadTimeHours)}</td>
                      <td className="py-3">
                        <StatusGlyph {...statusFor(meeting.metRequirement)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-edge sm:hidden">
              {meetings.map((meeting) => (
                <article key={`mobile-${meeting.id}`} className="py-3 first:pt-0">
                  <h3 className="text-sm font-semibold text-content">{meeting.title}</h3>
                  <p className="text-xs uppercase tracking-wide text-content-tertiary">{meeting.meetingType}</p>
                  <dl className="mt-2 space-y-1 text-sm text-content-secondary">
                    <div>
                      <dt className="inline font-medium text-content-secondary">Starts: </dt>
                      <dd className="inline">{formatInCommunityTimezone(meeting.startsAt, timezone)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-content-secondary">Notice Posted: </dt>
                      <dd className="inline">{meeting.noticePostedAt ? formatInCommunityTimezone(meeting.noticePostedAt, timezone) : 'Not recorded'}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-content-secondary">Lead Time: </dt>
                      <dd className="inline">{formatLeadTime(meeting.leadTimeHours, meeting.requiredLeadTimeHours)}</dd>
                    </div>
                  </dl>
                  <StatusGlyph className="mt-2" {...statusFor(meeting.metRequirement)} />
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </Section>
  );
}
