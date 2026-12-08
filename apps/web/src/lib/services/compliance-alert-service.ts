/**
 * Compliance alert service — P2-41.
 *
 * Scans compliance checklist items for overdue entries and sends
 * a single digest-style compliance-alert notification to community admins.
 *
 * Designed to be called by the daily compliance-alerts cron job.
 */
import {
  communities,
  complianceChecklistItems,
  createScopedClient,
  visitorLog,
} from '@propertypro/db';
import { and, gte, inArray, isNull, lte } from '@propertypro/db/filters';
import {
  isOwedOverdue,
  postingClockApplies,
  type CommunityType,
  type OwedRowInput,
} from '@propertypro/shared';
// AUTHZ: Compliance alert cron — cross-community overdue scanning
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { sendNotification } from '@/lib/services/notification-service';
import type { ComplianceAlertEvent } from '@/lib/services/notification-service';
import { calculateRollingWindowStart } from '@/lib/utils/compliance-calculator';
import { getLinkedDocumentStatesByIds } from '@/lib/services/documents-service';
import { listMeetingsForComplianceScoring } from '@/lib/services/meeting-service';
import { withDerivedStatus, type MeetingScoring } from '@/lib/compliance/derive-checklist-status';
import { withMinutesDocumentStates } from '@/lib/compliance/load-checklist-with-status';
import {
  MEETING_NOTICE_TEMPLATE_KEYS,
  summarizeMeetingNotices,
} from '@/lib/compliance/meeting-notice-status';
import {
  MEETING_MINUTES_TEMPLATE_KEYS,
  MEETING_SCORING_WINDOW_MONTHS,
  minutesDocumentIds,
  summarizeMeetingMinutes,
  toMinutesInputs,
} from '@/lib/compliance/meeting-minutes-status';

export interface ComplianceAlertResult {
  communityId: number;
  overdueCount: number;
  notifiedCount: number;
}

interface OverdueItem {
  title: string;
  description: string;
  deadline: string;
  statuteReference: string;
  /** True when no live document is linked — nothing was ever posted (or it was deleted). */
  hasNoDocument: boolean;
}

interface ExpiringVisitorRow {
  communityId: number;
  id: number;
  visitorName: string;
  guestType: string;
  hostUserId: string | null;
  validUntil: Date | null;
}

export interface VisitorExpiryAlertResult {
  communityId: number;
  expiringCount: number;
  notifiedCount: number;
}

function formatVisitorExpiryDate(
  validUntil: Date,
  timezone: string,
): string {
  return validUntil.toLocaleString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
    timeZoneName: 'short',
  });
}

async function alertExpiringVisitorsForCommunity(
  communityId: number,
  timezone: string,
  rows: readonly ExpiringVisitorRow[],
  actorUserId?: string,
): Promise<VisitorExpiryAlertResult> {
  const expiringRows = rows.filter((row) => row.hostUserId && row.validUntil);
  let notifiedCount = 0;

  for (const row of expiringRows) {
    const validUntil = row.validUntil;
    if (!validUntil || !row.hostUserId) continue;

    const guestTypeLabel =
      row.guestType === 'permanent'
        ? 'permanent'
        : row.guestType === 'recurring'
          ? 'recurring'
          : 'visitor';
    const expiryDateLabel = formatVisitorExpiryDate(validUntil, timezone);

    notifiedCount += await sendNotification(
      communityId,
      {
        type: 'resident_notice',
        topic: 'visitor',
        title: `${row.visitorName} visitor pass expires soon`,
        description:
          `${row.visitorName}'s ${guestTypeLabel} visitor pass expires on ${expiryDateLabel}.`,
        severity: 'warning',
        recordId: String(row.id),
        // Intentionally omit sourceId so this remains immediate-only.
      },
      { type: 'specific_user', userId: row.hostUserId },
      actorUserId,
    );
  }

  return {
    communityId,
    expiringCount: expiringRows.length,
    notifiedCount,
  };
}

/**
 * Check a community's compliance checklist for overdue items and send
 * a single digest alert to community admins.
 *
 * Returns the number of overdue items found and how many admin recipients
 * were notified.
 *
 * Each row's status comes from `withDerivedStatus`, the Compliance page's own
 * rule, so the email and the page agree. Given `communityType`, the
 * meeting-notice and minutes rows are scored from the meetings as they are
 * there; without it those rows keep their document-based status.
 */
export async function checkAndAlertOverdueItems(
  communityId: number,
  actorUserId?: string,
  now: Date = new Date(),
  communityType?: CommunityType,
): Promise<ComplianceAlertResult> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.query(complianceChecklistItems);

  // Resolve deletion state for linked documents. Without this the alert path
  // would still read a soft-deleted document as "satisfied" while the
  // compliance UI (which does thread this through) shows the item as overdue
  // — the two surfaces must not disagree.
  const linkedDocumentIds = [
    ...new Set(
      rows
        .map((r) => r['documentId'] as number | null)
        .filter((v): v is number => typeof v === 'number'),
    ),
  ];
  const linkedStates = await getLinkedDocumentStatesByIds(
    communityId,
    linkedDocumentIds,
  );

  const scoresNotices =
    communityType !== undefined &&
    rows.some((r) => MEETING_NOTICE_TEMPLATE_KEYS.has(r['templateKey'] as string));
  const scoresMinutes =
    communityType !== undefined &&
    rows.some((r) => MEETING_MINUTES_TEMPLATE_KEYS.has(r['templateKey'] as string));
  const scoringMeetings =
    scoresNotices || scoresMinutes
      ? await listMeetingsForComplianceScoring(
        communityId,
        calculateRollingWindowStart(now, MEETING_SCORING_WINDOW_MONTHS),
      )
      : null;
  const documentStateById = await withMinutesDocumentStates(
    communityId,
    linkedStates,
    minutesDocumentIds(scoringMeetings ?? []),
  );
  const meetings: MeetingScoring | null =
    scoringMeetings && communityType !== undefined
      ? {
        notices: scoresNotices ? summarizeMeetingNotices(scoringMeetings, communityType, now) : null,
        minutes: scoresMinutes
          ? summarizeMeetingMinutes(toMinutesInputs(scoringMeetings, documentStateById), now)
          : null,
      }
      : null;

  const overdueItems: OverdueItem[] = [];

  for (const storedRow of rows) {
    // The caller only reaches here when the posting clock applies.
    const row = withDerivedStatus(storedRow, documentStateById, true, meetings, now);
    const deadline = row['deadline'] ? new Date(row['deadline'] as string) : null;
    const documentId = (row['documentId'] as number | null) ?? null;
    const linked = documentId != null ? documentStateById.get(documentId) : undefined;

    // A record posted late is recorded, not owed: no daily email about it.
    if (isOwedOverdue(row as OwedRowInput)) {
      // A draft is as absent to owners as a deleted file.
      const documentDeleted =
        linked != null && (linked.deletedAt != null || linked.isDraft);
      // A missed meeting notice or late minutes are late, not missing: it is
      // the meetings that were scored, not a document.
      const scoredFromMeetings = row['meetingNotices'] != null || row['meetingMinutes'] != null;
      overdueItems.push({
        hasNoDocument: !scoredFromMeetings && (documentId == null || documentDeleted),
        title: typeof row['title'] === 'string' ? row['title'] : 'Compliance Item',
        description: typeof row['description'] === 'string' ? row['description'] : '',
        deadline: deadline
          ? deadline.toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })
          : 'No deadline',
        statuteReference:
          typeof row['statuteReference'] === 'string'
            ? row['statuteReference']
            : 'Florida Statute §718.111(12)(g)',
      });
    }
  }

  if (overdueItems.length === 0) {
    return { communityId, overdueCount: 0, notifiedCount: 0 };
  }

  // Send ONE digest notification per community (not one per item)
  const event: ComplianceAlertEvent = {
    type: 'compliance_alert',
    alertTitle: `${overdueItems.length} compliance item${overdueItems.length > 1 ? 's' : ''} overdue`,
    alertDescription: overdueItems.map((i) => `${i.title} (${i.statuteReference})`).join('; '),
    dueDate: overdueItems[0]!.deadline,
    severity: 'critical',
    statuteReference: overdueItems.map((i) => i.statuteReference).join(', '),
    // The email's punch list. No owner: checklist items carry no assignee.
    items: overdueItems.map((i) => ({
      label: i.title,
      status: i.hasNoDocument ? ('missing' as const) : ('overdue' as const),
    })),
    sourceType: 'compliance',
    sourceId: String(communityId),
  };

  const notifiedCount = await sendNotification(communityId, event, 'community_admins', actorUserId);

  return {
    communityId,
    overdueCount: overdueItems.length,
    notifiedCount,
  };
}

// ---------------------------------------------------------------------------
// Cross-community cron entry point
// ---------------------------------------------------------------------------

export interface ComplianceAlertSummary {
  communitiesProcessed: number;
  totalOverdue: number;
  /** Sum of admin recipients reached across all communities (not notification count). */
  totalNotified: number;
  totalExpiringVisitors: number;
  totalExpiryNotifications: number;
  errors: number;
}

export interface ProcessComplianceAlertsOptions {
  communityIds?: number[];
}

/**
 * Iterate all compliance-enabled communities and check for overdue items.
 * Called by the daily cron at /api/v1/internal/compliance-alerts.
 *
 * Uses createUnscopedClient() to list communities, then createScopedClient()
 * per community via checkAndAlertOverdueItems.
 */
export async function processComplianceAlerts(
  now: Date = new Date(),
  options?: ProcessComplianceAlertsOptions,
): Promise<ComplianceAlertSummary> {
  const db = createUnscopedClient();
  const expiryHorizon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const activeCommunities = await db
    .select({
      id: communities.id,
      communityType: communities.communityType,
      unitCount: communities.unitCount,
      timezone: communities.timezone,
    })
    .from(communities)
    .where(isNull(communities.deletedAt));

  const requestedCommunityIds = options?.communityIds;
  const requestedCommunityIdSet =
    requestedCommunityIds && requestedCommunityIds.length > 0
      ? new Set(requestedCommunityIds)
      : null;

  const complianceCommunities = activeCommunities.filter(
    (c) =>
      (c.communityType === 'condo_718' || c.communityType === 'hoa_720')
      && (requestedCommunityIdSet ? requestedCommunityIdSet.has(c.id) : true),
  );
  const complianceCommunityIds = complianceCommunities.map((community) => community.id);

  const expiringVisitors = complianceCommunityIds.length === 0
    ? []
    : await db
      .select({
        communityId: visitorLog.communityId,
        id: visitorLog.id,
        visitorName: visitorLog.visitorName,
        guestType: visitorLog.guestType,
        hostUserId: visitorLog.hostUserId,
        validUntil: visitorLog.validUntil,
      })
      .from(visitorLog)
      .where(
        and(
          inArray(visitorLog.communityId, complianceCommunityIds),
          inArray(visitorLog.guestType, ['recurring', 'permanent']),
          gte(visitorLog.validUntil, now),
          lte(visitorLog.validUntil, expiryHorizon),
          isNull(visitorLog.revokedAt),
          isNull(visitorLog.deletedAt),
        ),
      );

  const expiringVisitorsByCommunity = new Map<number, ExpiringVisitorRow[]>();
  for (const visitor of expiringVisitors) {
    const rows = expiringVisitorsByCommunity.get(visitor.communityId) ?? [];
    rows.push(visitor);
    expiringVisitorsByCommunity.set(visitor.communityId, rows);
  }

  const summary: ComplianceAlertSummary = {
    communitiesProcessed: 0,
    totalOverdue: 0,
    totalNotified: 0,
    totalExpiringVisitors: 0,
    totalExpiryNotifications: 0,
    errors: 0,
  };

  for (const community of complianceCommunities) {
    try {
      // Below the website rule's size threshold there is no posting clock, so
      // nothing can be overdue — and an overdue digest citing the statute
      // would be false. Visitor expiry below is unrelated and still runs.
      const result = postingClockApplies(community)
        ? await checkAndAlertOverdueItems(community.id, undefined, now, community.communityType)
        : { communityId: community.id, overdueCount: 0, notifiedCount: 0 };
      const expiryResult = await alertExpiringVisitorsForCommunity(
        community.id,
        community.timezone,
        expiringVisitorsByCommunity.get(community.id) ?? [],
      );
      summary.communitiesProcessed++;
      summary.totalOverdue += result.overdueCount;
      summary.totalNotified += result.notifiedCount;
      summary.totalExpiringVisitors += expiryResult.expiringCount;
      summary.totalExpiryNotifications += expiryResult.notifiedCount;
    } catch (err) {
      summary.errors++;
      console.error(`[compliance-alerts] Failed for community ${community.id}:`, err);
    }
  }

  return summary;
}
