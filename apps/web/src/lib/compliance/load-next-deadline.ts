/**
 * Reads what the top bar's "Next deadline" needs and hands it to the pure rule.
 * Spec: docs/superpowers/specs/2026-11-30-shell-design.md §9.5.
 *
 * Read-only. It never writes, never completes an onboarding step, and never
 * creates checklist rows. A failed read throws: the caller answers 500, because
 * "nothing due" is a claim about every row and a failed read proves nothing.
 */
import { postingClockApplies, type CommunityType } from '@propertypro/shared';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';
import { dashboardMeetingBounds } from '@/lib/meetings/meeting-window';
import { getCommunityUnitCount } from '@/lib/services/community-profile-service';
import { listCommunityCalendarMeetings } from '@/lib/services/calendar-data-service';
import { loadChecklistWithStatus } from './load-checklist-with-status';
import { findNextStatutoryDeadline, type NextDeadline } from './next-deadline';

export type NextDeadlineResponse = NextDeadline & { applies: boolean };

export async function loadNextDeadline(args: {
  communityId: number;
  communityType: CommunityType;
  timeZone: string;
  now: Date;
}): Promise<NextDeadlineResponse> {
  const { communityId, communityType, timeZone, now } = args;

  // Below the statute's size threshold the posting clock does not run, so
  // there is nothing to read.
  // ponytail: the unit count is read here and again inside loadChecklistWithStatus,
  // one cheap indexed read twice per request. Trigger: this route's p95 shows the
  // second read, or loadChecklistWithStatus takes the count as an argument.
  const unitCount = await getCommunityUnitCount(communityId);
  if (!postingClockApplies({ communityType, unitCount })) {
    return { applies: false, state: 'quiet', more: 0, item: null };
  }

  const [checklist, meetings] = await Promise.all([
    loadChecklistWithStatus(communityId, communityType, now),
    listCommunityCalendarMeetings(communityId, dashboardMeetingBounds(now, timeZone)),
  ]);

  const found = findNextStatutoryDeadline({
    checklist: checklist as unknown as ChecklistItemData[],
    meetings,
    communityType,
    now,
  });
  return { applies: true, ...found };
}
