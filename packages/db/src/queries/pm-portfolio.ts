import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import {
  calculateRollingWindowStart,
  MEETING_SCORING_WINDOW_MONTHS,
  PM_SCOPE_DB_ROLES,
  scoreCommunityCompliance,
  type CommunityType,
} from '@propertypro/shared';
import { db } from '../drizzle';
import { assessmentLineItems } from '../schema/assessment-line-items';
import { billingGroups } from '../schema/billing-groups';
import { communities } from '../schema/communities';
import { complianceChecklistItems } from '../schema/compliance-checklist-items';
import { documents } from '../schema/documents';
import { leases } from '../schema/leases';
import { leaseCurrentOnSql, leaseExpiringBetweenSql } from './lease-current';
import { maintenanceRequests } from '../schema/maintenance-requests';
import { meetingDocuments } from '../schema/meeting-documents';
import { meetings } from '../schema/meetings';
import { pendingSignups } from '../schema/pending-signups';
import { siteBlocks } from '../schema/site-blocks';
import { units } from '../schema/units';
import { userRoles } from '../schema/user-roles';
import { violationFines } from '../schema/violation-fines';
import { violations } from '../schema/violations';
import { escapeLikePattern } from './like-pattern';

export interface PortfolioQueryFilters {
  communityType?: 'condo_718' | 'hoa_720' | 'apartment';
  search?: string;
}

export interface ManagedCommunityPortfolioRow {
  communityId: number;
  communityName: string;
  slug: string;
  communityType: 'condo_718' | 'hoa_720' | 'apartment';
  timezone: string;
  residentCount: number;
  totalUnits: number;
  openMaintenanceRequests: number;
  /** Count of distinct units with an active lease (apartment only, else 0) */
  occupiedUnits: number;
  /** Rounded occupancy percentage (apartment only when totalUnits > 0, else null) */
  occupancyRate: number | null;
  /** When the community first chose or kept a look. Null = still on its suggested look. */
  siteOnboardingCompletedAt: Date | null;
  /** When the public site was first published. Null = no public site yet. */
  sitePublishedAt: Date | null;
  /** True when the community has at least one unpublished draft site_block. */
  hasUnpublishedSiteDrafts: boolean;
}

function toCountMap<T extends { communityId: number; count: number }>(
  rows: readonly T[],
): Map<number, number> {
  return new Map(rows.map((row) => [row.communityId, Number(row.count)]));
}

/**
 * Returns true when the given user holds a PM-scope role
 * (`PM_SCOPE_DB_ROLES` = property_manager / root_manager) in at least one
 * non-deleted community. Intentionally unscoped — callers must only expose
 * this through `@propertypro/db/unsafe`.
 */
export async function isPmAdminInAnyCommunity(
  userId: string,
): Promise<boolean> {
  const row = await db
    .select({ communityId: userRoles.communityId })
    .from(userRoles)
    .innerJoin(communities, eq(communities.id, userRoles.communityId))
    .where(
      and(
        eq(userRoles.userId, userId),
        // v3-only: PM_SCOPE_DB_ROLES is ['property_manager','root_manager'].
        inArray(userRoles.role, [...PM_SCOPE_DB_ROLES]),
        isNull(communities.deletedAt),
      ),
    )
    .limit(1);

  return row.length > 0;
}

/**
 * The ids of the communities `userId` manages (property or root manager, not
 * deleted), lowest first, at most `limit` of them. The Communities page asks
 * for two to learn whether there is exactly one, and if so which.
 *
 * Cross-community by design, like `isPmAdminInAnyCommunity`: it reads only
 * the caller's own role rows.
 */
export async function findManagedCommunityIdsUnscoped(userId: string, limit: number): Promise<number[]> {
  const rows = await db
    .select({ communityId: userRoles.communityId })
    .from(userRoles)
    .innerJoin(communities, eq(communities.id, userRoles.communityId))
    .where(
      and(
        eq(userRoles.userId, userId),
        inArray(userRoles.role, [...PM_SCOPE_DB_ROLES]),
        isNull(communities.deletedAt),
      ),
    )
    .groupBy(userRoles.communityId)
    .orderBy(asc(userRoles.communityId))
    .limit(limit);
  return rows.map((r) => Number(r.communityId));
}

/**
 * Whether `userId` has an Add Community checkout that is still open, or paid
 * but not yet set up. The Communities page stays put while one exists rather
 * than sending a one-community manager to their dashboard: a second community
 * is on its way, and its confirmation lands on that page.
 *
 * `pending_signups` is a global table (no community yet); this reads only the
 * caller's own rows.
 */
export async function hasOpenAddCommunityCheckoutUnscoped(userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: pendingSignups.id })
    .from(pendingSignups)
    .where(
      and(
        eq(pendingSignups.authUserId, userId),
        inArray(pendingSignups.status, ['checkout_started', 'payment_completed', 'provisioning']),
        sql`${pendingSignups.payload}->>'kind' = 'add_to_group'`,
        // Every add-to-group row is written with an expiry; one without is a
        // leftover from before that, not a checkout in progress.
        gt(pendingSignups.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export interface AddCommunityFacts {
  /** Billing groups `userId` owns that are not deleted. */
  ownedBillingGroupIds: number[];
  /** One row per management role `userId` holds in a community that is not deleted. */
  managedRoles: Array<{
    communityId: number;
    role: string;
    billingGroupId: number | null;
    hasStripeCustomer: boolean;
  }>;
}

/**
 * What deciding "may `userId` add a community?" needs: the billing groups they
 * own and every management role they hold. The decision itself lives in the
 * web app (`decideAddCommunityAccess`).
 *
 * Cross-community by design: it reads only the caller's own billing groups and
 * role rows.
 */
export async function findAddCommunityFactsUnscoped(userId: string): Promise<AddCommunityFacts> {
  const [groups, roles] = await Promise.all([
    db
      .select({ id: billingGroups.id })
      .from(billingGroups)
      .where(and(eq(billingGroups.ownerUserId, userId), isNull(billingGroups.deletedAt))),
    db
      .select({
        communityId: userRoles.communityId,
        role: userRoles.role,
        billingGroupId: communities.billingGroupId,
        stripeCustomerId: communities.stripeCustomerId,
      })
      .from(userRoles)
      .innerJoin(communities, eq(communities.id, userRoles.communityId))
      .where(
        and(
          eq(userRoles.userId, userId),
          inArray(userRoles.role, [...PM_SCOPE_DB_ROLES]),
          isNull(communities.deletedAt),
        ),
      ),
  ]);
  return {
    ownedBillingGroupIds: groups.map((g) => Number(g.id)),
    managedRoles: roles.map((r) => ({
      communityId: Number(r.communityId),
      role: r.role,
      billingGroupId: r.billingGroupId == null ? null : Number(r.billingGroupId),
      hasStripeCustomer: typeof r.stripeCustomerId === 'string' && r.stripeCustomerId.length > 0,
    })),
  };
}

/**
 * Unscoped PM portfolio query helper.
 *
 * This helper intentionally performs cross-community reads for a PM user and
 * therefore must only be exposed through `@propertypro/db/unsafe`.
 */
export async function findManagedCommunitiesPortfolioUnscoped(
  pmUserId: string,
  filters: PortfolioQueryFilters = {},
): Promise<ManagedCommunityPortfolioRow[]> {
  const conditions: SQL[] = [
    eq(userRoles.userId, pmUserId),
    // role-v3: this role set is v3-only — ['property_manager','root_manager'].
    inArray(userRoles.role, [...PM_SCOPE_DB_ROLES]),
    isNull(communities.deletedAt),
  ];

  if (filters.communityType) {
    conditions.push(eq(communities.communityType, filters.communityType));
  }

  if (filters.search) {
    // Literal match: `%` and `_` in what the user typed are not wildcards.
    const pattern = `%${escapeLikePattern(filters.search.trim())}%`;
    conditions.push(or(ilike(communities.name, pattern), ilike(communities.slug, pattern))!);
  }

  const managedRows = await db
    .select({
      communityId: communities.id,
      communityName: communities.name,
      slug: communities.slug,
      communityType: communities.communityType,
      timezone: communities.timezone,
      siteOnboardingCompletedAt: communities.siteOnboardingCompletedAt,
      sitePublishedAt: communities.sitePublishedAt,
    })
    .from(userRoles)
    .innerJoin(communities, eq(communities.id, userRoles.communityId))
    .where(and(...conditions))
    .orderBy(communities.name);

  if (managedRows.length === 0) {
    return [];
  }

  const communityIds = managedRows.map((row) => row.communityId);
  const apartmentIds = managedRows
    .filter((row) => row.communityType === 'apartment')
    .map((row) => row.communityId);

  // Use -1 sentinel when no apartments are managed so the occupied branch
  // always emits, keeping the union arity constant for type-safety.
  const apartmentIdsForUnion = apartmentIds.length > 0 ? apartmentIds : [-1];

  const residentsQuery = db
    .select({
      communityId: userRoles.communityId,
      metric: sql<string>`'resident'`,
      count: sql<number>`count(*)::int`,
    })
    .from(userRoles)
    .where(and(inArray(userRoles.communityId, communityIds), eq(userRoles.role, 'resident')))
    .groupBy(userRoles.communityId);

  const unitsQuery = db
    .select({
      communityId: units.communityId,
      metric: sql<string>`'unit'`,
      count: sql<number>`count(*)::int`,
    })
    .from(units)
    .where(and(inArray(units.communityId, communityIds), isNull(units.deletedAt)))
    .groupBy(units.communityId);

  const maintenanceQuery = db
    .select({
      communityId: maintenanceRequests.communityId,
      metric: sql<string>`'maintenance'`,
      count: sql<number>`count(*)::int`,
    })
    .from(maintenanceRequests)
    .where(
      and(
        inArray(maintenanceRequests.communityId, communityIds),
        isNull(maintenanceRequests.deletedAt),
        inArray(maintenanceRequests.status, ['open', 'submitted', 'acknowledged', 'in_progress']),
      ),
    )
    .groupBy(maintenanceRequests.communityId);

  const occupiedQuery = db
    .select({
      communityId: leases.communityId,
      metric: sql<string>`'occupied'`,
      count: sql<number>`count(distinct ${leases.unitId})::int`,
    })
    .from(leases)
    .where(
      and(
        inArray(leases.communityId, apartmentIdsForUnion),
        leaseCurrentOnSql(sql`CURRENT_DATE`),
      ),
    )
    .groupBy(leases.communityId);

  // Count of unpublished draft site_blocks per community — drives the
  // "Draft saved" pill on the communities table. Same union arity
  // ({ communityId, metric, count }) as the other portfolio aggregates.
  const siteDraftsQuery = db
    .select({
      communityId: siteBlocks.communityId,
      metric: sql<string>`'site_draft'`,
      count: sql<number>`count(*)::int`,
    })
    .from(siteBlocks)
    .where(
      and(
        inArray(siteBlocks.communityId, communityIds),
        eq(siteBlocks.isDraft, true),
        isNull(siteBlocks.deletedAt),
      ),
    )
    .groupBy(siteBlocks.communityId);

  const allCounts = (await unionAll(
    residentsQuery,
    unitsQuery,
    maintenanceQuery,
    occupiedQuery,
    siteDraftsQuery,
  )) as Array<{ communityId: number; metric: string; count: number }>;

  const residentCountsRaw = allCounts.filter((row) => row.metric === 'resident');
  const unitCountsRaw = allCounts.filter((row) => row.metric === 'unit');
  const maintenanceCountsRaw = allCounts.filter((row) => row.metric === 'maintenance');
  const occupiedUnitsRaw = allCounts.filter((row) => row.metric === 'occupied');
  const siteDraftCountsRaw = allCounts.filter((row) => row.metric === 'site_draft');

  const residentCounts = toCountMap(residentCountsRaw);
  const unitCounts = toCountMap(unitCountsRaw);
  const maintenanceCounts = toCountMap(maintenanceCountsRaw);
  const occupiedUnitCounts = toCountMap(occupiedUnitsRaw);
  const siteDraftCounts = toCountMap(siteDraftCountsRaw);

  return managedRows.map((row) => {
    const totalUnits = unitCounts.get(row.communityId) ?? 0;
    const occupiedUnits =
      row.communityType === 'apartment' ? (occupiedUnitCounts.get(row.communityId) ?? 0) : 0;
    const occupancyRate =
      row.communityType === 'apartment' && totalUnits > 0
        ? Math.round((occupiedUnits / totalUnits) * 100)
        : null;

    return {
      communityId: row.communityId,
      communityName: row.communityName,
      slug: row.slug,
      communityType: row.communityType,
      timezone: row.timezone,
      residentCount: residentCounts.get(row.communityId) ?? 0,
      totalUnits,
      openMaintenanceRequests: maintenanceCounts.get(row.communityId) ?? 0,
      occupiedUnits,
      occupancyRate,
      siteOnboardingCompletedAt: row.siteOnboardingCompletedAt ?? null,
      sitePublishedAt: row.sitePublishedAt ?? null,
      hasUnpublishedSiteDrafts: (siteDraftCounts.get(row.communityId) ?? 0) > 0,
    };
  });
}

// ─── Dashboard KPI Types ───

export interface DashboardKpis {
  totalUnits: number;
  occupancyRate: number | null;
  occupancyDelta: number | null;
  openMaintenance: number;
  maintenanceDelta: number | null;
  /** Null from this query; see `getPortfolioDashboard`. Filled by apps/web's portfolio summary. */
  complianceScore: number | null;
  complianceDelta: number | null;
  delinquencyTotal: number;
  delinquencyDelta: number | null;
  expiringLeases: number;
}

export interface DashboardCommunityRow extends ManagedCommunityPortfolioRow {
  outstandingBalanceCents: number;
}

export interface DashboardFilters extends PortfolioQueryFilters {
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
  /**
   * Return every row, unsorted beyond the name order, and ignore limit/offset.
   * For callers that derive more per-row data and then sort and page
   * themselves (the Communities page summary).
   */
  unpaginated?: boolean;
}

export interface PortfolioDashboardResult {
  kpis: DashboardKpis;
  communities: DashboardCommunityRow[];
  totalCount: number;
}

function calcDelta(current: number, prior: number): number | null {
  if (prior === 0) return current > 0 ? 100 : null;
  return Math.round(((current - prior) / prior) * 100);
}

/**
 * Aggregate portfolio dashboard data — KPIs with trend deltas + per-community rows.
 *
 * **Authorization contract:** callers MUST verify PM role via
 * `isPmAdminInAnyCommunity` before calling.
 */
export async function getPortfolioDashboard(
  pmUserId: string,
  filters: DashboardFilters = {},
): Promise<PortfolioDashboardResult> {
  // 1. Get base portfolio rows (reuse existing function for community list)
  const allRows = await findManagedCommunitiesPortfolioUnscoped(pmUserId, {
    communityType: filters.communityType,
    search: filters.search,
  });

  if (allRows.length === 0) {
    return {
      kpis: {
        totalUnits: 0,
        occupancyRate: null,
        occupancyDelta: null,
        openMaintenance: 0,
        maintenanceDelta: null,
        complianceScore: null,
        complianceDelta: null,
        delinquencyTotal: 0,
        delinquencyDelta: null,
        expiringLeases: 0,
      },
      communities: [],
      totalCount: 0,
    };
  }

  const communityIds = allRows.map((r) => r.communityId);
  const apartmentIds = allRows
    .filter((r) => r.communityType === 'apartment')
    .map((r) => r.communityId);

  const now = sql`NOW()`;
  const thirtyDaysAgo = sql`NOW() - INTERVAL '30 days'`;
  const sixtyDaysAgo = sql`NOW() - INTERVAL '60 days'`;
  const sixtyDaysFromNow = sql`NOW() + INTERVAL '60 days'`;

  // 2. Parallel aggregate queries for KPI deltas
  const [
    maintenanceTrend,
    delinquencyData,
    occupancyPrior,
    expiringLeaseCount,
  ] = await Promise.all([
    // Maintenance trend: current 30d vs prior 30d
    db
      .select({
        currentPeriod: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.createdAt} > ${thirtyDaysAgo})::int`,
        priorPeriod: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.createdAt} BETWEEN ${sixtyDaysAgo} AND ${thirtyDaysAgo})::int`,
      })
      .from(maintenanceRequests)
      .where(
        and(
          inArray(maintenanceRequests.communityId, communityIds),
          isNull(maintenanceRequests.deletedAt),
        ),
      ),

    // Delinquency: sum of overdue assessment line items by community
    db
      .select({
        communityId: assessmentLineItems.communityId,
        totalCents: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}), 0)::int`,
      })
      .from(assessmentLineItems)
      .where(
        and(
          inArray(assessmentLineItems.communityId, communityIds),
          isNull(assessmentLineItems.deletedAt),
          eq(assessmentLineItems.status, 'overdue'),
        ),
      )
      .groupBy(assessmentLineItems.communityId),

    // Occupancy 30 days ago (apartment only) for trend
    apartmentIds.length > 0
      ? db
          .select({
            count: sql<number>`count(distinct ${leases.unitId})::int`,
          })
          .from(leases)
          .where(
            and(
              inArray(leases.communityId, apartmentIds),
              leaseCurrentOnSql(sql`(${thirtyDaysAgo})::date`),
            ),
          )
      : Promise.resolve([{ count: 0 }]),

    // Leases expiring within 60 days
    apartmentIds.length > 0
      ? db
          .select({
            count: sql<number>`count(*)::int`,
          })
          .from(leases)
          .where(
            and(
              inArray(leases.communityId, apartmentIds),
              leaseExpiringBetweenSql(sql`CURRENT_DATE`, sql`(${sixtyDaysFromNow})::date`),
            ),
          )
      : Promise.resolve([{ count: 0 }]),

  ]);

  // 3. Compute KPIs
  const totalUnits = allRows.reduce((sum, r) => sum + r.totalUnits, 0);
  const totalOccupied = allRows
    .filter((r) => r.communityType === 'apartment')
    .reduce((sum, r) => sum + r.occupiedUnits, 0);
  const totalApartmentUnits = allRows
    .filter((r) => r.communityType === 'apartment')
    .reduce((sum, r) => sum + r.totalUnits, 0);
  const currentOccupancy =
    totalApartmentUnits > 0 ? Math.round((totalOccupied / totalApartmentUnits) * 100) : null;
  const priorOccupied = occupancyPrior[0]?.count ?? 0;
  const priorOccupancy =
    totalApartmentUnits > 0 ? Math.round((priorOccupied / totalApartmentUnits) * 100) : null;

  const openMaintenance = allRows.reduce((sum, r) => sum + r.openMaintenanceRequests, 0);
  const mTrend = maintenanceTrend[0];

  const delinquencyMap = new Map(delinquencyData.map((row) => [row.communityId, row.totalCents]));
  const delinquencyTotal = allRows.reduce(
    (sum, r) => sum + (delinquencyMap.get(r.communityId) ?? 0),
    0,
  );

  const kpis: DashboardKpis = {
    totalUnits,
    occupancyRate: currentOccupancy,
    occupancyDelta:
      currentOccupancy !== null && priorOccupancy !== null
        ? currentOccupancy - priorOccupancy
        : null,
    openMaintenance,
    maintenanceDelta: mTrend ? calcDelta(mTrend.currentPeriod, mTrend.priorPeriod) : null,
    // Not computed here: the score needs the Compliance page's per-row rule
    // (`scoreCommunityCompliance` in @propertypro/shared), which SQL cannot
    // apply. buildPortfolioSummary (apps/web) fills it from that rule.
    complianceScore: null,
    complianceDelta: null, // compliance trend requires historical snapshots — deferred
    delinquencyTotal,
    delinquencyDelta: null, // delinquency trend requires historical snapshots — deferred
    expiringLeases: expiringLeaseCount[0]?.count ?? 0,
  };

  // 4. Build community rows with outstanding balance
  const communityRows: DashboardCommunityRow[] = allRows.map((row) => ({
    ...row,
    outstandingBalanceCents: delinquencyMap.get(row.communityId) ?? 0,
  }));

  if (filters.unpaginated) {
    return { kpis, communities: communityRows, totalCount: communityRows.length };
  }

  // 5. Sort
  const { sortBy = 'communityName', sortDir = 'asc' } = filters;
  communityRows.sort((a, b) => {
    const aVal = (a as unknown as Record<string, unknown>)[sortBy];
    const bVal = (b as unknown as Record<string, unknown>)[sortBy];
    if (aVal == null && bVal == null) return 0;
    if (aVal == null) return 1;
    if (bVal == null) return -1;
    const cmp = typeof aVal === 'string' ? aVal.localeCompare(bVal as string) : Number(aVal) - Number(bVal);
    return sortDir === 'desc' ? -cmp : cmp;
  });

  // 6. Paginate
  const totalCount = communityRows.length;
  const offset = filters.offset ?? 0;
  const limit = filters.limit ?? 50;
  const paginated = communityRows.slice(offset, offset + limit);

  return { kpis, communities: paginated, totalCount };
}

// ─── Per-community status inputs (Communities page) ───

export interface PortfolioCommunityStatusFacts {
  /** Raw `communities.subscription_plan`; the caller resolves it to plan features. */
  subscriptionPlan: string | null;
  /** Declared unit/parcel count — what the website rule's size threshold reads. */
  unitCount: number | null;
  /** Raw `communities.branding` JSON; the caller resolves the live look. */
  branding: unknown;
}

export interface PortfolioChecklistRow {
  communityId: number;
  /** Which checklist item; the meeting-notice rows are scored from meetings. */
  templateKey: string;
  isApplicable: boolean;
  documentId: number | null;
  documentPostedAt: Date | null;
  deadline: Date | null;
  rollingWindow: unknown;
}

export interface PortfolioLinkedDocumentState {
  /** The community the document belongs to. Scores read only their own. */
  communityId: number;
  deletedAt: Date | null;
  /** `posted_at` is null: owners cannot see it, so it satisfies nothing. */
  isDraft: boolean;
  /** `posted_at`: when owners could first open it. */
  postedAt?: Date | null;
  /** `received_at`: when the association received or created the record. */
  receivedAt?: Date | null;
}

export interface PortfolioStatusInputs {
  facts: Map<number, PortfolioCommunityStatusFacts>;
  /** Live (not soft-deleted) checklist rows of the condo/HOA communities asked for. */
  checklistRows: PortfolioChecklistRow[];
  /**
   * Every document linked from those rows, and every minutes document those
   * meetings name, soft-deleted ones included.
   */
  documentStates: Map<number, PortfolioLinkedDocumentState>;
  /**
   * Per checklist community, its live meetings starting on or after
   * `noticeMeetingsSince` — what scores the meeting-notice and minutes rows.
   * Empty when the caller passed no `noticeMeetingsSince`.
   */
  noticeMeetings: Map<number, PortfolioNoticeMeeting[]>;
}

export interface PortfolioNoticeMeeting {
  id: number;
  title: string;
  meetingType: string;
  startsAt: Date;
  noticePostedAt: Date | null;
  /** When the minutes went on the record (the posting stamp). */
  minutesApprovedAt: Date | null;
  /** The document that is the meeting's minutes, when one is named. */
  minutesDocumentId: number | null;
  /** Either one makes the notice 14 days, even for a board meeting. */
  considersSpecialAssessment: boolean;
  considersUseRuleChange: boolean;
  /** When each document was attached; the 7-day documents rule reads these. */
  documentsAttachedAt: Date[];
}

/**
 * Everything the Communities page needs to derive each community's status,
 * read in a fixed number of queries however many communities there are:
 * one for the community facts, one for the checklist rows, one for the
 * meetings that score the meeting-notice and minutes rows, one for those
 * meetings' document attachment times, and one for the documents those rows
 * and meetings name.
 *
 * The rows are returned raw on purpose. The status rule (`withDerivedStatus`
 * in apps/web) is the one the Compliance page uses; deriving it here in SQL
 * would make a third copy of it.
 *
 * **Authorization contract:** callers MUST pass only community ids the actor
 * manages (from `findManagedCommunitiesPortfolioUnscoped`).
 */
export async function findPortfolioStatusInputsUnscoped(
  communityIds: readonly number[],
  checklistCommunityIds: readonly number[],
  noticeMeetingsSince?: Date,
): Promise<PortfolioStatusInputs> {
  const facts = new Map<number, PortfolioCommunityStatusFacts>();
  const noticeMeetings = new Map<number, PortfolioNoticeMeeting[]>();
  if (communityIds.length === 0) {
    return { facts, checklistRows: [], documentStates: new Map(), noticeMeetings };
  }

  const [factRows, checklistRows, meetingRows] = await Promise.all([
    db
      .select({
        communityId: communities.id,
        subscriptionPlan: communities.subscriptionPlan,
        unitCount: communities.unitCount,
        branding: communities.branding,
      })
      .from(communities)
      .where(inArray(communities.id, [...communityIds])),
    checklistCommunityIds.length === 0
      ? Promise.resolve([] as PortfolioChecklistRow[])
      : db
          .select({
            communityId: complianceChecklistItems.communityId,
            templateKey: complianceChecklistItems.templateKey,
            isApplicable: complianceChecklistItems.isApplicable,
            documentId: complianceChecklistItems.documentId,
            documentPostedAt: complianceChecklistItems.documentPostedAt,
            deadline: complianceChecklistItems.deadline,
            rollingWindow: complianceChecklistItems.rollingWindow,
          })
          .from(complianceChecklistItems)
          .where(
            and(
              inArray(complianceChecklistItems.communityId, [...checklistCommunityIds]),
              isNull(complianceChecklistItems.deletedAt),
            ),
          ),
    checklistCommunityIds.length === 0 || noticeMeetingsSince === undefined
      ? Promise.resolve(
          [] as Array<Omit<PortfolioNoticeMeeting, 'documentsAttachedAt'> & { communityId: number }>,
        )
      : db
          .select({
            communityId: meetings.communityId,
            id: meetings.id,
            title: meetings.title,
            meetingType: meetings.meetingType,
            startsAt: meetings.startsAt,
            noticePostedAt: meetings.noticePostedAt,
            minutesApprovedAt: meetings.minutesApprovedAt,
            minutesDocumentId: meetings.minutesDocumentId,
            considersSpecialAssessment: meetings.considersSpecialAssessment,
            considersUseRuleChange: meetings.considersUseRuleChange,
          })
          .from(meetings)
          .where(
            and(
              inArray(meetings.communityId, [...checklistCommunityIds]),
              isNull(meetings.deletedAt),
              gte(meetings.startsAt, noticeMeetingsSince),
            ),
          )
          .orderBy(asc(meetings.startsAt), asc(meetings.id)),
  ]);

  const attachedAt = new Map<number, Date[]>();
  if (meetingRows.length > 0) {
    const links = await db
      .select({ meetingId: meetingDocuments.meetingId, attachedAt: meetingDocuments.attachedAt })
      .from(meetingDocuments)
      .where(
        and(
          inArray(meetingDocuments.meetingId, meetingRows.map((row) => row.id)),
          inArray(meetingDocuments.communityId, [...checklistCommunityIds]),
        ),
      );
    for (const link of links) {
      const list = attachedAt.get(link.meetingId) ?? [];
      list.push(link.attachedAt);
      attachedAt.set(link.meetingId, list);
    }
  }

  for (const { communityId, ...meeting } of meetingRows) {
    const list = noticeMeetings.get(communityId) ?? [];
    list.push({ ...meeting, documentsAttachedAt: attachedAt.get(meeting.id) ?? [] });
    noticeMeetings.set(communityId, list);
  }

  for (const row of factRows) {
    facts.set(row.communityId, {
      subscriptionPlan: row.subscriptionPlan ?? null,
      unitCount: row.unitCount ?? null,
      branding: row.branding ?? null,
    });
  }

  const linkedIds = [
    ...new Set(
      [
        ...checklistRows.map((row) => row.documentId),
        ...meetingRows.map((row) => row.minutesDocumentId),
      ].filter((id): id is number => typeof id === 'number'),
    ),
  ];
  const documentStates = new Map<number, PortfolioLinkedDocumentState>();
  if (linkedIds.length > 0) {
    // Soft-deleted documents included: a deleted file must read as "not
    // posted", which needs its row.
    // Limited to the checklist communities too: an id never reaches across
    // tenants even if a row named another community's document.
    const docRows = await db
      .select({
        id: documents.id,
        communityId: documents.communityId,
        deletedAt: documents.deletedAt,
        postedAt: documents.postedAt,
        receivedAt: documents.receivedAt,
      })
      .from(documents)
      .where(
        and(
          inArray(documents.id, linkedIds),
          inArray(documents.communityId, [...checklistCommunityIds]),
        ),
      );
    for (const row of docRows) {
      documentStates.set(row.id, {
        communityId: row.communityId,
        deletedAt: row.deletedAt ?? null,
        isDraft: row.postedAt === null,
        postedAt: row.postedAt ?? null,
        receivedAt: row.receivedAt ?? null,
      });
    }
  }

  return { facts, checklistRows, documentStates, noticeMeetings };
}

/**
 * One community's documents out of `PortfolioStatusInputs.documentStates`.
 * The map spans every community read, so a checklist row or meeting that named
 * another community's document (the app refuses to write one, but nothing in
 * the schema stops it) would otherwise be scored with that document. Score a
 * community only with this.
 */
export function documentStatesFor(
  inputs: Pick<PortfolioStatusInputs, 'documentStates'>,
  communityId: number,
): Map<number, PortfolioLinkedDocumentState> {
  const own = new Map<number, PortfolioLinkedDocumentState>();
  for (const [id, state] of inputs.documentStates) {
    if (state.communityId === communityId) own.set(id, state);
  }
  return own;
}

// ─── Report Query Types ───

export interface DateRange {
  from: Date;
  to: Date;
}

export interface MaintenanceVolumeRow {
  month: string;
  open: number;
  inProgress: number;
  resolved: number;
  total: number;
}

export interface MaintenanceVolumeReport {
  kpis: { totalRequests: number; avgResolutionDays: number; openRequests: number };
  chartData: MaintenanceVolumeRow[];
  tableData: Array<{
    communityName: string;
    totalRequests: number;
    open: number;
    avgResolutionDays: number;
    longestOpenDays: number;
  }>;
}

export interface ComplianceStatusRow {
  communityName: string;
  communityType: string;
  score: number;
  satisfied: number;
  overdue: number;
  missing: number;
}

export interface ComplianceStatusReport {
  /**
   * `null` when the report covers no condominium or HOA community: the report
   * does not apply, and a score of 0 would read as a failing portfolio.
   */
  kpis: { portfolioScore: number; atRiskCount: number; overdueDocuments: number } | null;
  chartData: ComplianceStatusRow[];
  tableData: ComplianceStatusRow[];
}

export interface OccupancyTrendRow {
  month: string;
  communityName: string;
  occupancyRate: number;
}

export interface OccupancyTrendsReport {
  /**
   * `null` when the report covers no apartment community: the report does not
   * apply, and an occupancy of 0% would read as an empty building.
   */
  kpis: { currentOccupancy: number; vacantUnits: number; expiringLeases: number } | null;
  chartData: OccupancyTrendRow[];
  tableData: Array<{
    communityName: string;
    totalUnits: number;
    occupied: number;
    vacant: number;
    occupancyRate: number;
    expiring60d: number;
  }>;
}

export interface ViolationSummaryRow {
  category: string;
  open: number;
  resolved: number;
  total: number;
}

export interface ViolationSummaryReport {
  kpis: { totalViolations: number; openViolations: number; totalFines: number };
  chartData: ViolationSummaryRow[];
  tableData: Array<{
    communityName: string;
    totalViolations: number;
    open: number;
    fined: number;
    resolved: number;
    totalFinesCents: number;
  }>;
}

export interface DelinquencyAgingRow {
  communityName: string;
  current0_30: number;
  days31_60: number;
  days61_90: number;
  days90Plus: number;
  total: number;
}

export interface DelinquencyAgingReport {
  kpis: { totalOutstandingCents: number; delinquentUnits: number; avgDaysOverdue: number };
  chartData: DelinquencyAgingRow[];
  tableData: (DelinquencyAgingRow & { unitsDelinquent: number })[];
}

/**
 * Resolves the list of managed community IDs for a PM.
 * Utility for report queries.
 */
async function getManagedCommunityIds(
  pmUserId: string,
  requestedIds?: number[],
): Promise<{ communityIds: number[]; communityMap: Map<number, { name: string; type: string }> }> {
  const allManaged = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
  const communityMap = new Map(
    allManaged.map((r) => [r.communityId, { name: r.communityName, type: r.communityType }]),
  );

  let communityIds = allManaged.map((r) => r.communityId);
  if (requestedIds && requestedIds.length > 0) {
    communityIds = requestedIds.filter((id) => communityMap.has(id));
  }

  return { communityIds, communityMap };
}

/**
 * Maintenance volume report — monthly counts by status.
 */
export async function getMaintenanceVolumeReport(
  pmUserId: string,
  communityIdFilter?: number[],
  dateRange?: DateRange,
): Promise<MaintenanceVolumeReport> {
  const { communityIds, communityMap } = await getManagedCommunityIds(pmUserId, communityIdFilter);
  if (communityIds.length === 0) {
    return { kpis: { totalRequests: 0, avgResolutionDays: 0, openRequests: 0 }, chartData: [], tableData: [] };
  }

  const conditions: SQL[] = [
    inArray(maintenanceRequests.communityId, communityIds),
    isNull(maintenanceRequests.deletedAt),
  ];
  if (dateRange) {
    conditions.push(gte(maintenanceRequests.createdAt, dateRange.from));
    conditions.push(lte(maintenanceRequests.createdAt, dateRange.to));
  }

  const [monthlyData, communityData, kpiData] = await Promise.all([
    db
      .select({
        month: sql<string>`to_char(${maintenanceRequests.createdAt}, 'YYYY-MM')`,
        open: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.status} IN ('open', 'submitted', 'acknowledged'))::int`,
        inProgress: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.status} = 'in_progress')::int`,
        resolved: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.status} IN ('resolved', 'closed'))::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(maintenanceRequests)
      .where(and(...conditions))
      .groupBy(sql`to_char(${maintenanceRequests.createdAt}, 'YYYY-MM')`)
      .orderBy(sql`to_char(${maintenanceRequests.createdAt}, 'YYYY-MM')`),

    db
      .select({
        communityId: maintenanceRequests.communityId,
        totalRequests: sql<number>`count(*)::int`,
        open: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.status} IN ('open', 'submitted', 'acknowledged', 'in_progress'))::int`,
        avgResolutionDays: sql<number>`coalesce(avg(EXTRACT(EPOCH FROM (${maintenanceRequests.updatedAt} - ${maintenanceRequests.createdAt})) / 86400) FILTER (WHERE ${maintenanceRequests.status} IN ('resolved', 'closed')), 0)::int`,
        longestOpenDays: sql<number>`coalesce(max(EXTRACT(EPOCH FROM (NOW() - ${maintenanceRequests.createdAt})) / 86400) FILTER (WHERE ${maintenanceRequests.status} IN ('open', 'submitted', 'acknowledged', 'in_progress')), 0)::int`,
      })
      .from(maintenanceRequests)
      .where(and(...conditions))
      .groupBy(maintenanceRequests.communityId),

    db
      .select({
        totalRequests: sql<number>`count(*)::int`,
        avgResolutionDays: sql<number>`coalesce(avg(EXTRACT(EPOCH FROM (${maintenanceRequests.updatedAt} - ${maintenanceRequests.createdAt})) / 86400) FILTER (WHERE ${maintenanceRequests.status} IN ('resolved', 'closed')), 0)::int`,
        openRequests: sql<number>`count(*) FILTER (WHERE ${maintenanceRequests.status} IN ('open', 'submitted', 'acknowledged', 'in_progress'))::int`,
      })
      .from(maintenanceRequests)
      .where(and(...conditions)),
  ]);

  return {
    kpis: kpiData[0] ?? { totalRequests: 0, avgResolutionDays: 0, openRequests: 0 },
    chartData: monthlyData,
    tableData: communityData.map((row) => ({
      communityName: communityMap.get(row.communityId)?.name ?? `Community ${row.communityId}`,
      totalRequests: row.totalRequests,
      open: row.open,
      avgResolutionDays: row.avgResolutionDays,
      longestOpenDays: row.longestOpenDays,
    })),
  };
}

/**
 * Compliance status report — per-community compliance breakdown, scored with
 * the Compliance page's own rule (`scoreCommunityCompliance`): a draft or
 * deleted file, a yearly record out of its window, a late posting and a
 * meeting with no notice are not met. It used to count any linked document as
 * met, so this report could say 100% while the community's own page did not.
 *
 * - `satisfied`: rows met.
 * - `overdue`: rows past their posting deadline.
 * - `missing`: rows not met (overdue included), as before.
 * A community with nothing applicable has no score and is left out. With no
 * condominium or HOA community in the report, `kpis` is `null`.
 */
export async function getComplianceStatusReport(
  pmUserId: string,
  communityIdFilter?: number[],
): Promise<ComplianceStatusReport> {
  const { communityIds, communityMap } = await getManagedCommunityIds(pmUserId, communityIdFilter);
  const condoHoaIds = communityIds.filter((id) => {
    const info = communityMap.get(id);
    return info && info.type !== 'apartment';
  });

  // Nothing to score: the report does not apply (see `ComplianceStatusReport.kpis`).
  if (condoHoaIds.length === 0) {
    return { kpis: null, chartData: [], tableData: [] };
  }

  const now = new Date();
  // Only managed condo/HOA ids reach this read (getManagedCommunityIds).
  const inputs = await findPortfolioStatusInputsUnscoped(
    condoHoaIds,
    condoHoaIds,
    calculateRollingWindowStart(now, MEETING_SCORING_WINDOW_MONTHS),
  );
  const checklistByCommunity = new Map<number, Array<Record<string, unknown>>>();
  for (const row of inputs.checklistRows) {
    const list = checklistByCommunity.get(row.communityId) ?? [];
    list.push(row as unknown as Record<string, unknown>);
    checklistByCommunity.set(row.communityId, list);
  }

  const rows: ComplianceStatusRow[] = [];
  let totalApplicable = 0;
  let totalSatisfied = 0;
  let totalOverdue = 0;
  for (const communityId of condoHoaIds) {
    const info = communityMap.get(communityId);
    const derived = scoreCommunityCompliance({
      communityType: (info?.type ?? 'condo_718') as CommunityType,
      unitCount: inputs.facts.get(communityId)?.unitCount ?? null,
      checklistRows: checklistByCommunity.get(communityId) ?? [],
      documentStates: documentStatesFor(inputs, communityId),
      meetings: inputs.noticeMeetings.get(communityId) ?? [],
      now,
    });
    if (!derived || derived.score === null) continue;
    totalApplicable += derived.applicable;
    totalSatisfied += derived.satisfied;
    totalOverdue += derived.pastDeadline;
    rows.push({
      communityName: info?.name ?? '',
      communityType: info?.type ?? '',
      score: derived.score,
      satisfied: derived.satisfied,
      overdue: derived.pastDeadline,
      missing: derived.applicable - derived.satisfied,
    });
  }

  const portfolioScore = totalApplicable > 0 ? Math.round((totalSatisfied / totalApplicable) * 100) : 0;
  const atRiskCount = rows.filter((r) => r.score < 80).length;

  return {
    kpis: { portfolioScore, atRiskCount, overdueDocuments: totalOverdue },
    // Lowest score first, in both (the table has always shown this order).
    chartData: rows.sort((a, b) => a.score - b.score),
    tableData: rows,
  };
}

/**
 * Violation summary report — by category and community.
 */
export async function getViolationSummaryReport(
  pmUserId: string,
  communityIdFilter?: number[],
  dateRange?: DateRange,
): Promise<ViolationSummaryReport> {
  const { communityIds, communityMap } = await getManagedCommunityIds(pmUserId, communityIdFilter);
  if (communityIds.length === 0) {
    return { kpis: { totalViolations: 0, openViolations: 0, totalFines: 0 }, chartData: [], tableData: [] };
  }

  const conditions: SQL[] = [
    inArray(violations.communityId, communityIds),
    isNull(violations.deletedAt),
  ];
  if (dateRange) {
    conditions.push(gte(violations.createdAt, dateRange.from));
    conditions.push(lte(violations.createdAt, dateRange.to));
  }

  const finesConditions: SQL[] = [
    inArray(violationFines.communityId, communityIds),
    isNull(violationFines.deletedAt),
    sql`${violationFines.status} != 'waived'`,
  ];

  const [categoryData, communityData, kpiData, totalFinesData, communityFinesData] = await Promise.all([
    db
      .select({
        category: violations.category,
        open: sql<number>`count(*) FILTER (WHERE ${violations.status} NOT IN ('resolved', 'dismissed'))::int`,
        resolved: sql<number>`count(*) FILTER (WHERE ${violations.status} IN ('resolved', 'dismissed'))::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(violations)
      .where(and(...conditions))
      .groupBy(violations.category)
      .orderBy(sql`count(*) DESC`),

    db
      .select({
        communityId: violations.communityId,
        totalViolations: sql<number>`count(*)::int`,
        open: sql<number>`count(*) FILTER (WHERE ${violations.status} NOT IN ('resolved', 'dismissed'))::int`,
        fined: sql<number>`count(*) FILTER (WHERE ${violations.status} = 'fined')::int`,
        resolved: sql<number>`count(*) FILTER (WHERE ${violations.status} IN ('resolved', 'dismissed'))::int`,
      })
      .from(violations)
      .where(and(...conditions))
      .groupBy(violations.communityId),

    db
      .select({
        totalViolations: sql<number>`count(*)::int`,
        openViolations: sql<number>`count(*) FILTER (WHERE ${violations.status} NOT IN ('resolved', 'dismissed'))::int`,
      })
      .from(violations)
      .where(and(...conditions)),

    // Total fines across portfolio (excluding waived)
    db
      .select({
        totalCents: sql<number>`coalesce(sum(${violationFines.amountCents}), 0)::int`,
      })
      .from(violationFines)
      .where(and(...finesConditions)),

    // Per-community fines (excluding waived)
    db
      .select({
        communityId: violationFines.communityId,
        totalCents: sql<number>`coalesce(sum(${violationFines.amountCents}), 0)::int`,
      })
      .from(violationFines)
      .where(and(...finesConditions))
      .groupBy(violationFines.communityId),
  ]);

  const communityFinesMap = new Map(communityFinesData.map((row) => [row.communityId, row.totalCents]));

  return {
    kpis: {
      totalViolations: kpiData[0]?.totalViolations ?? 0,
      openViolations: kpiData[0]?.openViolations ?? 0,
      totalFines: totalFinesData[0]?.totalCents ?? 0,
    },
    chartData: categoryData.map((row) => ({
      category: row.category ?? 'Other',
      open: row.open,
      resolved: row.resolved,
      total: row.total,
    })),
    tableData: communityData.map((row) => ({
      communityName: communityMap.get(row.communityId)?.name ?? '',
      totalViolations: row.totalViolations,
      open: row.open,
      fined: row.fined,
      resolved: row.resolved,
      totalFinesCents: communityFinesMap.get(row.communityId) ?? 0,
    })),
  };
}

/**
 * Delinquency aging report — 30/60/90/90+ day buckets by community.
 */
export async function getDelinquencyAgingReport(
  pmUserId: string,
  communityIdFilter?: number[],
): Promise<DelinquencyAgingReport> {
  const { communityIds, communityMap } = await getManagedCommunityIds(pmUserId, communityIdFilter);
  if (communityIds.length === 0) {
    return { kpis: { totalOutstandingCents: 0, delinquentUnits: 0, avgDaysOverdue: 0 }, chartData: [], tableData: [] };
  }

  const agingData = await db
    .select({
      communityId: assessmentLineItems.communityId,
      current0_30: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}) FILTER (WHERE CURRENT_DATE - ${assessmentLineItems.dueDate}::date BETWEEN 0 AND 30), 0)::int`,
      days31_60: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}) FILTER (WHERE CURRENT_DATE - ${assessmentLineItems.dueDate}::date BETWEEN 31 AND 60), 0)::int`,
      days61_90: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}) FILTER (WHERE CURRENT_DATE - ${assessmentLineItems.dueDate}::date BETWEEN 61 AND 90), 0)::int`,
      days90Plus: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}) FILTER (WHERE CURRENT_DATE - ${assessmentLineItems.dueDate}::date > 90), 0)::int`,
      total: sql<number>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}), 0)::int`,
      unitsDelinquent: sql<number>`count(distinct ${assessmentLineItems.unitId})::int`,
      avgDays: sql<number>`coalesce(avg(CURRENT_DATE - ${assessmentLineItems.dueDate}::date), 0)::int`,
    })
    .from(assessmentLineItems)
    .where(
      and(
        inArray(assessmentLineItems.communityId, communityIds),
        isNull(assessmentLineItems.deletedAt),
        eq(assessmentLineItems.status, 'overdue'),
      ),
    )
    .groupBy(assessmentLineItems.communityId);

  const totalOutstandingCents = agingData.reduce((s, r) => s + r.total, 0);
  const totalDelinquentUnits = agingData.reduce((s, r) => s + r.unitsDelinquent, 0);
  const avgDaysOverdue =
    agingData.length > 0
      ? Math.round(
          agingData.reduce((s, r) => s + r.avgDays * r.unitsDelinquent, 0) /
          Math.max(agingData.reduce((s, r) => s + r.unitsDelinquent, 0), 1)
        )
      : 0;

  const rows = agingData.map((row) => ({
    communityName: communityMap.get(row.communityId)?.name ?? '',
    current0_30: row.current0_30,
    days31_60: row.days31_60,
    days61_90: row.days61_90,
    days90Plus: row.days90Plus,
    total: row.total,
    unitsDelinquent: row.unitsDelinquent,
  }));

  return {
    kpis: { totalOutstandingCents, delinquentUnits: totalDelinquentUnits, avgDaysOverdue },
    chartData: rows.map(({ unitsDelinquent, ...rest }) => rest),
    tableData: rows,
  };
}

/**
 * Occupancy trends report — monthly occupancy by apartment community. With no
 * apartment community in the report, `kpis` is `null`.
 */
export async function getOccupancyTrendsReport(
  pmUserId: string,
  communityIdFilter?: number[],
  dateRange?: DateRange,
): Promise<OccupancyTrendsReport> {
  const { communityIds, communityMap } = await getManagedCommunityIds(pmUserId, communityIdFilter);
  const apartmentIds = communityIds.filter((id) => communityMap.get(id)?.type === 'apartment');

  // No apartments: the report does not apply (see `OccupancyTrendsReport.kpis`).
  if (apartmentIds.length === 0) {
    return { kpis: null, chartData: [], tableData: [] };
  }

  // Get current snapshot per community
  const [currentData, expiringCount] = await Promise.all([
    db
      .select({
        communityId: units.communityId,
        totalUnits: sql<number>`count(*)::int`,
        occupied: sql<number>`count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM ${leases}
          WHERE ${leases.unitId} = ${units.id}
            AND ${leaseCurrentOnSql(sql`CURRENT_DATE`)}
        ))::int`,
      })
      .from(units)
      .where(
        and(
          inArray(units.communityId, apartmentIds),
          isNull(units.deletedAt),
        ),
      )
      .groupBy(units.communityId),

    db
      .select({ count: sql<number>`count(*)::int` })
      .from(leases)
      .where(
        and(
          inArray(leases.communityId, apartmentIds),
          leaseExpiringBetweenSql(sql`CURRENT_DATE`, sql`(NOW() + INTERVAL '60 days')::date`),
        ),
      ),
  ]);

  const totalUnits = currentData.reduce((s, r) => s + r.totalUnits, 0);
  const totalOccupied = currentData.reduce((s, r) => s + r.occupied, 0);
  const currentOccupancy = totalUnits > 0 ? Math.round((totalOccupied / totalUnits) * 100) : 0;

  const tableData = currentData.map((row) => ({
    communityName: communityMap.get(row.communityId)?.name ?? '',
    totalUnits: row.totalUnits,
    occupied: row.occupied,
    vacant: row.totalUnits - row.occupied,
    occupancyRate: row.totalUnits > 0 ? Math.round((row.occupied / row.totalUnits) * 100) : 0,
    expiring60d: 0, // Simplified — would need per-community lease count
  }));

  return {
    kpis: {
      currentOccupancy,
      vacantUnits: totalUnits - totalOccupied,
      expiringLeases: expiringCount[0]?.count ?? 0,
    },
    chartData: [], // Intentionally empty — monthly trend requires date-series generation (deferred to chart component)
    tableData,
  };
}
