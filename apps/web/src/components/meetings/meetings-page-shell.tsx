'use client';

import { startTransition, useDeferredValue, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { endOfMonth, format, isSameDay, startOfMonth } from 'date-fns';
import { Button } from '@/components/ui/button';
import { PAGE_TAB, PAGE_TABS_LIST } from '@/components/shared/page-tabs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageHeader } from '@/components/shared/page-header';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionError } from '@propertypro/ui/components/shared/section';
import { MonthGrid } from '@/components/calendar/month-grid';
import { DayDetailPanel } from '@/components/calendar/day-detail-panel';
import { MeetingDetailModal } from '@/components/calendar/meeting-detail-modal';
import { MeetingForm, type MeetingTypeOption } from '@/components/meetings/meeting-form';
import dynamic from 'next/dynamic';
import { MeetingMinutesList } from '@/components/meetings/meeting-minutes-list';
import { MeetingSchedule } from '@/components/meetings/meeting-schedule';
import { NextNoticeStrip } from '@/components/meetings/next-notice-strip';
import { useCalendarEvents, useMeetings } from '@/hooks/use-meetings';
import { getCalendarEventDateKey } from '@/lib/calendar/event-types';
import { minutesOwedCount, nextNoticeOwed } from '@/lib/meetings/meeting-status';
import { meetingNoticeRulesApply, type CommunityRole, type CommunityType } from '@propertypro/shared';

// The first-run guide and waiting state render only before any meeting exists.
const MeetingsSetup = dynamic(() => import('./meetings-empty').then((m) => m.MeetingsSetup), {
  loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
});
const MeetingsWaiting = dynamic(() => import('./meetings-empty').then((m) => m.MeetingsWaiting), {
  loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" />,
});

/**
 * Three readings of one set, one at a time.
 *
 * The old screen stacked the calendar, the selected day, an empty-state card
 * and a reminders card into one column — five cards competing for the same
 * glance. Per the design prototype (pp-meetings.js) a Calendar / Schedule /
 * Minutes switcher sits in the page toolbar, one view mounts at a time, and
 * exactly one piece of cross-view context is carried: the next notice owed.
 */
type MeetingsView = 'calendar' | 'schedule' | 'minutes';

const VIEWS: ReadonlyArray<{ value: MeetingsView; label: string }> = [
  { value: 'calendar', label: 'Calendar' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'minutes', label: 'Minutes' },
];

/** Anything unknown is the calendar — the view the route has always opened on. */
function coerceMeetingsView(value: string | null): MeetingsView {
  switch (value) {
    case 'schedule':
    case 'minutes':
      return value;
    default:
      return 'calendar';
  }
}

interface MeetingsPageShellProps {
  communityId: number;
  userId: string;
  role: CommunityRole;
  timezone: string;
  /** Passed to the meeting form so it can compute the notice lead time. */
  communityType: CommunityType;
  canWrite: boolean;
}

export function MeetingsPageShell({
  communityId,
  userId: _userId,
  role: _role,
  timezone,
  communityType,
  canWrite,
}: MeetingsPageShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const view = coerceMeetingsView(searchParams.get('view'));

  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDate, setSelectedDate] = useState<Date | null>(new Date());
  const [activeMeetingId, setActiveMeetingId] = useState<number | null>(null);
  const [editingMeetingId, setEditingMeetingId] = useState<number | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createType, setCreateType] = useState<MeetingTypeOption | undefined>(undefined);

  // `?meeting=<id>` — set by the `/meetings/<id>` redirect that emails and
  // notifications link to — opens that meeting once, then leaves the URL so a
  // reload or a shared link does not reopen a dialog the user closed. Read from
  // the live search params, not at mount, so a soft navigation onto this page
  // (a notification clicked while it is already open) still opens it. The
  // dialog does its own scoped read, so a meeting the user cannot open shows
  // its error state rather than someone else's data.
  const linkedMeetingParam = searchParams.get('meeting');
  useEffect(() => {
    if (linkedMeetingParam === null) return;
    const linkedId = Number(linkedMeetingParam);
    if (Number.isInteger(linkedId) && linkedId > 0) {
      setActiveMeetingId(linkedId);
    }
    const params = new URLSearchParams(searchParams.toString());
    params.delete('meeting');
    const rest = params.toString();
    router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [linkedMeetingParam, pathname, router, searchParams]);

  const now = new Date();
  // An apartment community owes no meeting notice, so nothing here tracks one.
  const tracksNotice = meetingNoticeRulesApply(communityType);

  // Every meeting, for the schedule, the minutes list, the tab count and the
  // notice strip — none of which is bounded by the month on screen.
  const meetingsQuery = useMeetings(communityId);
  const meetings = meetingsQuery.data ?? [];
  // Deadline tracking — the owed-minutes count and the next notice owed — is
  // the manager's to-do list, so only a viewer who can write sees it (D4).
  // A failed read is not "nothing owed": the strip's place says so instead.
  const owedUnknown = canWrite && meetingsQuery.isError;
  const owedMinutes = canWrite && !owedUnknown ? minutesOwedCount(meetings, now) : 0;
  const noticeOwed = canWrite && !owedUnknown ? nextNoticeOwed(meetings, now) : null;
  // First run is the ALL-TIME count, not the month on screen (audit F-11).
  const firstRun = meetingsQuery.isSuccess && meetings.length === 0;
  // Until the count is known, neither the guide nor the full page: no flash
  // of tabs and "Create Meeting" that then vanish.
  const meetingsPending = meetingsQuery.isLoading;
  const showViews = !firstRun && !meetingsPending;
  // After the first meeting is created the guide gives way to the page:
  // start on the calendar, where the new meeting shows, whatever ?view= says.
  const wasFirstRun = useRef(firstRun);
  useEffect(() => {
    if (wasFirstRun.current && !firstRun && meetingsQuery.isSuccess) handleViewChange('calendar');
    wasFirstRun.current = firstRun;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on the first-run edge only
  }, [firstRun]);

  const deferredMonth = useDeferredValue(currentMonth);
  const rangeStart = format(startOfMonth(deferredMonth), 'yyyy-MM-dd');
  const rangeEnd = format(endOfMonth(deferredMonth), 'yyyy-MM-dd');
  const eventsQuery = useCalendarEvents(communityId, rangeStart, rangeEnd);
  const events = eventsQuery.data ?? [];

  const selectedDateEvents = selectedDate
    ? events.filter((event) => getCalendarEventDateKey(event, timezone) === format(selectedDate, 'yyyy-MM-dd'))
    : [];

  function handleMonthChange(nextMonth: Date) {
    startTransition(() => {
      setCurrentMonth(startOfMonth(nextMonth));
      if (selectedDate && !isSameDay(startOfMonth(selectedDate), startOfMonth(nextMonth))) {
        setSelectedDate(startOfMonth(nextMonth));
      }
    });
  }

  function handleViewChange(nextValue: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', coerceMeetingsView(nextValue));
    // `replace`, not `push`: Back should leave the page, not walk every view.
    window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
  }

  const calendar = (
    <Section bare className="flex flex-col gap-5">
      <p className="text-sm text-content-secondary">Calendar timezone: {timezone}.</p>

      {eventsQuery.isError ? (
        <AlertBanner
          status="danger"
          variant="subtle"
          title="Couldn't load calendar events"
          description="Something went wrong while loading your meetings."
          action={
            <Button size="sm" onClick={() => eventsQuery.refetch()}>
              Try again
            </Button>
          }
        />
      ) : (
        <MonthGrid
          events={events}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          currentMonth={currentMonth}
          onMonthChange={handleMonthChange}
          communityTimezone={timezone}
          isLoading={eventsQuery.isLoading}
        />
      )}

      {!eventsQuery.isError && !eventsQuery.isLoading && !eventsQuery.isPlaceholderData && events.length === 0 ? (
        // Meetings exist, just not this month: say so plainly (audit F-11).
        <p className="rounded-md border border-edge-subtle bg-surface-card p-4 text-sm text-content-secondary">
          Nothing scheduled in {format(deferredMonth, 'MMMM yyyy')}.
        </p>
      ) : selectedDate ? (
        <DayDetailPanel
          date={selectedDate}
          events={selectedDateEvents}
          communityId={communityId}
          communityTimezone={timezone}
          canCreateMeeting={canWrite}
          onCreateMeeting={() => setShowCreateForm(true)}
          onViewMeetingDetail={setActiveMeetingId}
          onClose={() => setSelectedDate(null)}
        />
      ) : null}
    </Section>
  );

  return (
    <Tabs value={view} onValueChange={handleViewChange}>
      <PageLayout
        template="canvas"
        header={
          <PageHeader
            title="Meetings & Calendar"
            actions={canWrite && !firstRun && !meetingsPending ? <Button onClick={() => setShowCreateForm(true)}>Create Meeting</Button> : undefined}
          />
        }
        tabs={
          firstRun || meetingsPending ? undefined : (
            <TabsList aria-label="View" className={PAGE_TABS_LIST}>
              {VIEWS.map((option) => (
                <TabsTrigger key={option.value} value={option.value} className={PAGE_TAB}>
                  {option.label}
                  {option.value === 'minutes' && owedMinutes > 0 ? (
                    <>
                      {' '}
                      <span className="rounded-full bg-status-warning-subtle px-1.5 text-xs font-semibold text-status-warning">
                        {owedMinutes}
                      </span>
                      <span className="sr-only"> owed</span>
                    </>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          )
        }
      >
        <div className="flex flex-col gap-5">
          {firstRun && canWrite ? (
            <MeetingsSetup
              tracksNotice={tracksNotice}
              onSchedule={(type) => {
                setCreateType(type);
                setShowCreateForm(true);
              }}
            />
          ) : null}
          {firstRun && !canWrite ? <MeetingsWaiting communityId={communityId} tracksNotice={tracksNotice} /> : null}

          {owedUnknown && view === 'calendar' ? (
            <Section>
              <SectionError
                message="We couldn't check notices and minutes owed"
                onRetry={() => meetingsQuery.refetch()}
              />
            </Section>
          ) : null}

          {noticeOwed ? (
            <NextNoticeStrip
              communityId={communityId}
              meeting={noticeOwed}
              now={now}
              timeZone={timezone}
              canWrite={canWrite}
              onOpen={setActiveMeetingId}
            />
          ) : null}

          {meetingsPending ? <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" /> : null}

          {/* One panel per tab, so each trigger's aria-controls names a real
              element. Radix renders the children of the selected one only. */}
          {showViews ? (
            <>
              <TabsContent value="calendar" className="mt-0">
                {calendar}
              </TabsContent>
              <TabsContent value="schedule" className="mt-0">
                <MeetingSchedule
                  meetings={meetings}
                  now={now}
                  timeZone={timezone}
                  isLoading={meetingsQuery.isLoading}
                  isError={meetingsQuery.isError}
                  onRetry={() => meetingsQuery.refetch()}
                  canWrite={canWrite}
                  tracksNotice={tracksNotice}
                  onOpenMeeting={setActiveMeetingId}
                  onCreateMeeting={() => setShowCreateForm(true)}
                />
              </TabsContent>
              <TabsContent value="minutes" className="mt-0">
                <MeetingMinutesList
                  communityId={communityId}
                  meetings={meetings}
                  now={now}
                  timeZone={timezone}
                  isLoading={meetingsQuery.isLoading}
                  isError={meetingsQuery.isError}
                  onRetry={() => meetingsQuery.refetch()}
                  canWrite={canWrite}
                  onOpenMeeting={setActiveMeetingId}
                />
              </TabsContent>
            </>
          ) : null}

          {/* During the first run there are no tabs, but the calendar still
              shows if this month has other events (assessment due dates come
              through the same feed). */}
          {firstRun && view === 'calendar' && events.length > 0 ? calendar : null}

          {showCreateForm ? (
            <MeetingForm
              communityId={communityId}
              communityTimezone={timezone}
              communityType={communityType}
              initialMeetingType={createType}
              onClose={() => {
                setShowCreateForm(false);
                setCreateType(undefined);
              }}
              onSuccess={() => {
                setShowCreateForm(false);
                setCreateType(undefined);
              }}
            />
          ) : null}

          {editingMeetingId ? (
            <MeetingForm
              communityId={communityId}
              communityTimezone={timezone}
              communityType={communityType}
              meetingId={editingMeetingId}
              onClose={() => setEditingMeetingId(null)}
              onSuccess={() => {
                setEditingMeetingId(null);
              }}
            />
          ) : null}

          {activeMeetingId ? (
            <MeetingDetailModal
              communityId={communityId}
              communityTimezone={timezone}
              meetingId={activeMeetingId}
              canWrite={canWrite}
              onClose={() => setActiveMeetingId(null)}
              onEdit={(meetingId) => {
                setActiveMeetingId(null);
                setEditingMeetingId(meetingId);
              }}
              onDeleted={() => {
                setActiveMeetingId(null);
              }}
            />
          ) : null}
        </div>
      </PageLayout>
    </Tabs>
  );
}
