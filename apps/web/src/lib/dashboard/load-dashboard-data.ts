import {
  createScopedClient,
} from '@propertypro/db';
import {
  getFeaturesForCommunity,
} from '@propertypro/shared';
import type { CommunityMembership } from '@/lib/api/community-membership';
import {
  type DashboardAnnouncement,
  type DashboardMeeting,
  type DashboardViolationSummary,
  toFirstName,
} from './dashboard-selectors';
import { resolveTimezone } from '@/lib/utils/timezone';
import { listMyPendingSigners } from '@/lib/services/esign-service';
import { getViolationReadUnitIds, residentVisibleViolationsWhere } from '@/lib/violations/common';
import {
  getDashboardOpenMaintenanceCount,
  getDashboardUserLookup,
  getDashboardViolationSummary,
  listDashboardAnnouncements,
  listDashboardMeetings,
} from './dashboard-queries';

export interface DashboardPendingSigner {
  signerId: number;
  /** What the request is called: the sender's subject, else the template, else a plain label. */
  title: string;
  expiresAt: string | null;
  submissionExternalId: string;
  /** Null when it is not their turn, or under a support session. */
  slug: string | null;
  canSign: boolean;
  /** Who they are waiting for when `canSign` is false. */
  waitingFor: string | null;
  createdAt: string;
}

export interface DashboardData {
  communityName: string;
  firstName: string;
  timezone: string;
  announcements: DashboardAnnouncement[];
  meetings: DashboardMeeting[];
  violationSummary: DashboardViolationSummary | null;
  pendingSigners: DashboardPendingSigner[];
  openMaintenanceCount: number;
}

export async function loadDashboardData(
  communityId: number,
  userId: string,
  membership: CommunityMembership,
  /** `support`: a support session acting as this person never gets a signing link. */
  options?: { support?: boolean },
): Promise<DashboardData> {
  const scoped = createScopedClient(communityId);
  const features = getFeaturesForCommunity(membership.communityType);
  const userLookupPromise = getDashboardUserLookup(scoped, userId);
  const pendingSignersPromise = userLookupPromise.then(async (userLookup) => {
    if (!features.hasEsign || !userLookup.email) {
      return [] as DashboardPendingSigner[];
    }

    const raw = await listMyPendingSigners(communityId, userId, userLookup.email, {
      support: options?.support === true,
    });
    return raw.map((r) => ({
      signerId: r.signerId,
      title: r.title,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      submissionExternalId: r.submissionExternalId,
      slug: r.slug,
      canSign: r.canSign,
      waitingFor: r.waitingFor,
      createdAt: r.createdAt.toISOString(),
    }));
  });

  const [
    userLookup,
    announcements,
    meetings,
    violationSummary,
    openMaintenanceCount,
    pendingSigners,
  ] = await Promise.all([
    userLookupPromise,
    listDashboardAnnouncements(scoped, membership),
    listDashboardMeetings(scoped),
    getViolationReadUnitIds(scoped, membership, userId).then((unitIds) =>
      getDashboardViolationSummary(
        scoped,
        unitIds,
        residentVisibleViolationsWhere(membership, userId),
      ),
    ),
    getDashboardOpenMaintenanceCount(scoped),
    pendingSignersPromise,
  ]);

  return {
    communityName: membership.communityName,
    firstName: toFirstName(userLookup.fullName),
    timezone: resolveTimezone(membership.timezone),
    announcements,
    meetings,
    violationSummary,
    pendingSigners,
    openMaintenanceCount,
  };
}
