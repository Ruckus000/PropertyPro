'use client';

import { useState } from 'react';
import { AlertBanner } from '@/components/shared/alert-banner';
import { EmptyState } from '@/components/shared/empty-state';
import { StatusBadge } from '@/components/shared/status-badge';
import { TimeLeft } from '@/components/shared/time-left';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { MeetingListItem } from '@/hooks/use-meetings';
import { noticeShortfall } from '@/lib/compliance/notice-window';
import { MEETING_TYPE_TOKENS, resolveEndsAt } from '@/lib/calendar/event-types';
import {
  deadlineLevel,
  describeMeetingStatus,
  formatShortDate,
  meetingNoticeClock,
  noticeWindowLabel,
  splitSchedule,
  timeLeftShows,
} from '@/lib/meetings/meeting-status';
import type { MeetingType } from '@/lib/utils/meeting-calculator';
import { formatShortDate as formatDateWithYear } from '@/lib/utils/format-date';
import { cn } from '@/lib/utils';

type ScheduleRange = 'upcoming' | 'past';

interface MeetingScheduleProps {
  meetings: MeetingListItem[];
  now: Date;
  timeZone: string;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  canWrite: boolean;
  /**
   * Whether a notice rule governs these meetings (`meetingNoticeRulesApply`).
   * An apartment community has none, so it gets no Notice window column and
   * no notice status.
   */
  tracksNotice: boolean;
  onOpenMeeting: (meetingId: number) => void;
  onCreateMeeting: () => void;
}

function formatTime(value: string | Date, timeZone: string): string {
  return new Date(value).toLocaleTimeString('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });
}

function meetingTypeLabel(meetingType: string): string {
  return MEETING_TYPE_TOKENS[meetingType as MeetingType]?.label ?? meetingType;
}

function RangeButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number | null;
  onClick: () => void;
}) {
  return (
    <Button variant={active ? 'outline' : 'ghost'} size="sm" aria-pressed={active} onClick={onClick}>
      {label}
      {count === null ? null : (
        <>
          {' '}
          <span className="text-content-tertiary">{count}</span>
        </>
      )}
    </Button>
  );
}

/**
 * The Schedule view: Upcoming / Past over one table.
 *
 * The row's own title is the affordance — the same idiom the document list
 * uses — so every column holds nothing but text. Widths are content-derived:
 * only the Meeting column carries a hint, and it is the one that absorbs
 * slack. Narrow screens fold When into the title cell and drop the notice
 * window; the status stays, because it is the column that says what is owed.
 * So does what a held meeting's notice column says when something was wrong:
 * posted late, or none on record.
 *
 * The notice window and status columns are the manager's deadline tracking
 * ("post by…", "late", "Notice was due…"), so only a viewer who can write
 * sees them (D4). A reader gets the meeting and when it is.
 */
export function MeetingSchedule({
  meetings,
  now,
  timeZone,
  isLoading,
  isError,
  onRetry,
  canWrite,
  tracksNotice,
  onOpenMeeting,
  onCreateMeeting,
}: MeetingScheduleProps) {
  const [range, setRange] = useState<ScheduleRange>('upcoming');
  const { upcoming, past } = splitSchedule(meetings, now);
  const shown = range === 'upcoming' ? upcoming : past;

  let body: React.ReactNode;
  if (isError) {
    body = (
      <div className="p-6">
        <AlertBanner
          status="danger"
          variant="subtle"
          title="Couldn't load meetings"
          description="Something went wrong while loading your meetings."
          action={
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          }
        />
      </div>
    );
  } else if (isLoading) {
    body = (
      <div role="status" className="space-y-3 p-6">
        <span className="sr-only">Loading meetings…</span>
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    );
  } else if (shown.length === 0) {
    body =
      range === 'upcoming' ? (
        // The page shows first-run guidance when there are no meetings at all;
        // here meetings exist, just none ahead (audit F-11).
        <EmptyState
          size="sm"
          title="Nothing scheduled ahead"
          description="Upcoming meetings appear here as they're scheduled."
          action={canWrite ? <Button variant="outline" onClick={onCreateMeeting}>Schedule Meeting</Button> : undefined}
        />
      ) : (
        <EmptyState
          size="sm"
          title="Nothing in the past yet"
          description="Meetings appear here once they have happened."
        />
      );
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-2/5">Meeting</TableHead>
            <TableHead className="hidden md:table-cell">When</TableHead>
            {canWrite ? (
              <>
                {tracksNotice ? <TableHead className="hidden lg:table-cell">Notice window</TableHead> : null}
                <TableHead>Status</TableHead>
              </>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((meeting) => {
            const isUpcoming = new Date(meeting.startsAt).getTime() >= now.getTime();
            const endsAt = resolveEndsAt(new Date(meeting.startsAt), meeting.endsAt);
            const { noticePostBy } = meeting.deadlines;
            // Null when no notice rule governs this meeting: nothing to track.
            const notice =
              tracksNotice && noticePostBy !== null
                ? {
                    postBy: noticePostBy,
                    clock: meetingNoticeClock({ noticePostBy, noticePostedAt: meeting.noticePostedAt }, now),
                  }
                : null;
            // How late a held meeting's notice went up; null when it was not.
            const heldLate =
              notice && !isUpcoming && meeting.noticePostedAt
                ? noticeShortfall(new Date(notice.postBy), new Date(meeting.noticePostedAt))
                : null;
            return (
              <TableRow key={meeting.id}>
                <TableCell>
                  <button
                    type="button"
                    onClick={() => onOpenMeeting(meeting.id)}
                    className="text-left text-sm font-medium text-content hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                  >
                    {meeting.title}
                  </button>
                  <div className="text-xs text-content-tertiary">
                    {meetingTypeLabel(meeting.meetingType)} · {meeting.location}
                  </div>
                  <div className="text-xs text-content-tertiary md:hidden">
                    {formatDateWithYear(meeting.startsAt, timeZone)} · {formatTime(meeting.startsAt, timeZone)}
                  </div>
                  {canWrite && heldLate ? (
                    // One urgency signal per row: while minutes are still
                    // owed the Status badge is it, so these words stay plain.
                    <div
                      className={cn(
                        'lg:hidden',
                        meeting.minutesApprovedAt
                          ? 'text-sm font-semibold text-status-danger'
                          : 'text-xs text-content-tertiary',
                      )}
                    >
                      Notice posted {heldLate.shortfallLabel} late
                    </div>
                  ) : null}
                  {canWrite && notice && !isUpcoming && !meeting.noticePostedAt ? (
                    <div className="text-xs text-content-tertiary lg:hidden">No notice on record</div>
                  ) : null}
                </TableCell>
                <TableCell className="hidden tabular-nums md:table-cell">
                  {formatDateWithYear(meeting.startsAt, timeZone)}
                  <div className="text-xs text-content-tertiary">
                    {formatTime(meeting.startsAt, timeZone)} – {formatTime(endsAt, timeZone)}
                  </div>
                </TableCell>
                {canWrite ? (
                  <>
                    {tracksNotice ? (
                      <TableCell className="hidden lg:table-cell">
                        {notice ? (
                          <>
                            {noticeWindowLabel(meeting)}
                            <div className="text-xs text-content-tertiary">
                              {!isUpcoming && timeLeftShows(notice.clock) && notice.clock.state === 'met_late' ? (
                                <TimeLeft
                                  short
                                  clock={notice.clock}
                                  level={deadlineLevel(notice.clock, now)}
                                  basis="statute"
                                  now={now}
                                  timeZone={timeZone}
                                />
                              ) : meeting.noticePostedAt ? (
                                `posted ${formatShortDate(meeting.noticePostedAt, timeZone)} · ${formatTime(meeting.noticePostedAt, timeZone)}`
                              ) : !isUpcoming ? (
                                'No notice on record'
                              ) : (
                                `post by ${formatShortDate(notice.postBy, timeZone)} · ${formatTime(notice.postBy, timeZone)}`
                              )}
                            </div>
                          </>
                        ) : null}
                      </TableCell>
                    ) : null}
                    <TableCell>
                      {isUpcoming && notice ? (
                        // One urgency signal per row, in the one cell shown at
                        // every width: the chip while notice is owed or was late,
                        // "Noticed" only for a notice posted in time.
                        timeLeftShows(notice.clock) ? (
                          <TimeLeft
                            short
                            clock={notice.clock}
                            level={deadlineLevel(notice.clock, now)}
                            basis="statute"
                            now={now}
                            timeZone={timeZone}
                          />
                        ) : (
                          <StatusBadge
                            status="compliant"
                            label={
                              meeting.noticePostedAt
                                ? `Noticed ${formatShortDate(meeting.noticePostedAt, timeZone)}`
                                : 'Noticed'
                            }
                            subtle
                          />
                        )
                      ) : (
                        (() => {
                          const status = describeMeetingStatus(meeting, now, timeZone);
                          return <StatusBadge status={status.badge} label={status.label} subtle />;
                        })()
                      )}
                    </TableCell>
                  </>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    );
  }

  return (
    <Card className="border-edge-subtle bg-surface-card">
      <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-edge-subtle">
        <h2 className="font-semibold leading-none tracking-tight">Schedule</h2>
        <div className="flex items-center gap-2" role="group" aria-label="Range">
          <RangeButton
            active={range === 'upcoming'}
            label="Upcoming"
            count={isError ? null : upcoming.length}
            onClick={() => setRange('upcoming')}
          />
          <RangeButton
            active={range === 'past'}
            label="Past"
            count={isError ? null : past.length}
            onClick={() => setRange('past')}
          />
        </div>
      </CardHeader>
      <CardContent className="p-0">{body}</CardContent>
    </Card>
  );
}
