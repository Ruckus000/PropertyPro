import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/schema';
import { communities } from '../src/schema/communities';
import { documents } from '../src/schema/documents';
import { complianceChecklistItems } from '../src/schema/compliance-checklist-items';
import { leases } from '../src/schema/leases';
import { maintenanceRequests } from '../src/schema/maintenance-requests';
import { meetingDocuments } from '../src/schema/meeting-documents';
import { meetings } from '../src/schema/meetings';
import { siteBlocks } from '../src/schema/site-blocks';
import { sitePages } from '../src/schema/site-pages';
import { units } from '../src/schema/units';
import { userRoles } from '../src/schema/user-roles';
import { users } from '../src/schema/users';

const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

const COMMUNITY_A_SLUG = '__test_pm_portfolio_a__';
const COMMUNITY_B_SLUG = '__test_pm_portfolio_b__';
const COMMUNITY_C_SLUG = '__test_pm_portfolio_c__';

describeDb('pm portfolio unsafe query helper (integration)', () => {
  let sqlClient: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle>;
  let pmUserId: string;
  let outsiderUserId: string;
  let communityAId: number;
  let communityBId: number;
  let communityCId: number;
  let submittedByUserId: string;
  let deletedOnlyPmUserId: string;
  let mixedRoleUserId: string;
  let homePageAId: number;
  let homePageBId: number;

  beforeAll(async () => {
    const module = await import('../src/unsafe');
    // Runtime import guard for helper export shape.
    expect(typeof module.findManagedCommunitiesPortfolioUnscoped).toBe('function');

    sqlClient = postgres(process.env.DATABASE_URL!, { prepare: false });
    db = drizzle(sqlClient, { schema });

    // Clear old test communities and dependent rows via cascade.
    await db.delete(communities).where(inArray(communities.slug, [COMMUNITY_A_SLUG, COMMUNITY_B_SLUG, COMMUNITY_C_SLUG]));

    pmUserId = randomUUID();
    outsiderUserId = randomUUID();
    submittedByUserId = randomUUID();
    deletedOnlyPmUserId = randomUUID();
    mixedRoleUserId = randomUUID();

    await db.insert(users).values([
      {
        id: pmUserId,
        email: `pm+${COMMUNITY_A_SLUG}@example.com`,
        fullName: 'PM User',
      },
      {
        id: outsiderUserId,
        email: `outsider+${COMMUNITY_A_SLUG}@example.com`,
        fullName: 'Outsider User',
      },
      {
        id: submittedByUserId,
        email: `submitter+${COMMUNITY_A_SLUG}@example.com`,
        fullName: 'Submitter User',
      },
      {
        id: deletedOnlyPmUserId,
        email: `deleted-only-pm+${COMMUNITY_A_SLUG}@example.com`,
        fullName: 'Deleted Community PM User',
      },
      {
        id: mixedRoleUserId,
        email: `mixed-role+${COMMUNITY_A_SLUG}@example.com`,
        fullName: 'Mixed Role User',
      },
    ]);

    const insertedCommunities = await db
      .insert(communities)
      .values([
        {
          name: 'PM Portfolio A',
          slug: COMMUNITY_A_SLUG,
          communityType: 'condo_718',
          timezone: 'America/New_York',
        },
        {
          name: 'PM Portfolio B',
          slug: COMMUNITY_B_SLUG,
          communityType: 'apartment',
          timezone: 'America/Chicago',
        },
        {
          name: 'PM Portfolio C',
          slug: COMMUNITY_C_SLUG,
          communityType: 'hoa_720',
          timezone: 'America/New_York',
        },
      ])
      .returning({ id: communities.id, slug: communities.slug });

    communityAId = insertedCommunities.find((row) => row.slug === COMMUNITY_A_SLUG)!.id;
    communityBId = insertedCommunities.find((row) => row.slug === COMMUNITY_B_SLUG)!.id;
    communityCId = insertedCommunities.find((row) => row.slug === COMMUNITY_C_SLUG)!.id;

    await db.insert(userRoles).values([
      { userId: pmUserId, communityId: communityAId, role: 'property_manager', isUnitOwner: false, displayTitle: 'Property Manager Admin' },
      { userId: pmUserId, communityId: communityBId, role: 'property_manager', isUnitOwner: false, displayTitle: 'Property Manager Admin' },
      // The outsider is a board member of C — a RESIDENT with a board
      // designation (ADR-006), which grants no PM scope. This row used to read
      // `role: 'property_manager'` (plus `presetKey`/`permissions` keys that no
      // longer exist as columns, so drizzle dropped them silently): the
      // 2026-03-12 hybrid-model rewrite made board members `manager`, and the
      // v3 rename turned `manager` into `property_manager`. That made the
      // "no PM role" cases assert that a real PM gets nothing, and the query
      // correctly refused to comply.
      { userId: outsiderUserId, communityId: communityCId, role: 'resident', isUnitOwner: true, displayTitle: 'Board Member', designation: 'board_member' },
      // PM of A, but only a board-member resident of C: the portfolio must
      // stop at the communities where the user is actually a manager.
      { userId: mixedRoleUserId, communityId: communityAId, role: 'property_manager', isUnitOwner: false, displayTitle: 'Property Manager' },
      { userId: mixedRoleUserId, communityId: communityCId, role: 'resident', isUnitOwner: true, displayTitle: 'Board Member', designation: 'board_member' },
      { userId: submittedByUserId, communityId: communityAId, role: 'resident', isUnitOwner: false, displayTitle: 'Tenant' },
      { userId: submittedByUserId, communityId: communityBId, role: 'resident', isUnitOwner: false, displayTitle: 'Tenant' },
      { userId: deletedOnlyPmUserId, communityId: communityCId, role: 'property_manager', isUnitOwner: false, displayTitle: 'Property Manager Admin' },
    ]);

    // site_blocks.page_id is NOT NULL since 0048, with a composite
    // (community_id, page_id) FK, so a block needs its community's page.
    const insertedPages = await db
      .insert(sitePages)
      .values([
        { communityId: communityAId, name: 'Home', slug: '', isHome: true },
        { communityId: communityBId, name: 'Home', slug: '', isHome: true },
      ])
      .returning({ id: sitePages.id, communityId: sitePages.communityId });
    homePageAId = insertedPages.find((row) => row.communityId === communityAId)!.id;
    homePageBId = insertedPages.find((row) => row.communityId === communityBId)!.id;
  });

  beforeEach(async () => {
    await db.delete(maintenanceRequests).where(inArray(maintenanceRequests.communityId, [communityAId, communityBId, communityCId]));
    await db.delete(complianceChecklistItems).where(inArray(complianceChecklistItems.communityId, [communityAId, communityBId, communityCId]));
    await db.delete(meetings).where(inArray(meetings.communityId, [communityAId, communityBId, communityCId]));
    // Delete leases before units (FK: leases.unit_id -> units.id)
    await db.delete(leases).where(inArray(leases.communityId, [communityAId, communityBId, communityCId]));
    await db.delete(units).where(inArray(units.communityId, [communityAId, communityBId, communityCId]));
    await db.delete(siteBlocks).where(inArray(siteBlocks.communityId, [communityAId, communityBId, communityCId]));
    // Reset onboarding completion so each test starts from the "not onboarded" default.
    await db
      .update(communities)
      .set({ siteOnboardingCompletedAt: null })
      .where(inArray(communities.id, [communityAId, communityBId, communityCId]));
  });

  afterAll(async () => {
    await db.delete(communities).where(inArray(communities.slug, [COMMUNITY_A_SLUG, COMMUNITY_B_SLUG, COMMUNITY_C_SLUG]));
    await db
      .delete(users)
      .where(inArray(users.id, [pmUserId, outsiderUserId, submittedByUserId, deletedOnlyPmUserId, mixedRoleUserId]));
    await sqlClient.end();
  });

  it('isPmAdminInAnyCommunity returns true for PM users in active communities', async () => {
    const { isPmAdminInAnyCommunity } = await import('../src/unsafe');
    await expect(isPmAdminInAnyCommunity(pmUserId)).resolves.toBe(true);
  });

  it('isPmAdminInAnyCommunity returns false for users without PM role', async () => {
    const { isPmAdminInAnyCommunity } = await import('../src/unsafe');
    await expect(isPmAdminInAnyCommunity(outsiderUserId)).resolves.toBe(false);
  });

  it('isPmAdminInAnyCommunity excludes PM roles from soft-deleted communities', async () => {
    await db
      .update(communities)
      .set({ deletedAt: new Date() })
      .where(eq(communities.id, communityCId));

    try {
      const { isPmAdminInAnyCommunity } = await import('../src/unsafe');
      await expect(isPmAdminInAnyCommunity(deletedOnlyPmUserId)).resolves.toBe(false);
    } finally {
      await db
        .update(communities)
        .set({ deletedAt: null })
        .where(and(eq(communities.id, communityCId), eq(communities.slug, COMMUNITY_C_SLUG)));
    }
  });

  describe('findManagedCommunityIdsUnscoped (the one-community redirect)', () => {
    it('lists managed communities lowest id first, up to the limit', async () => {
      const { findManagedCommunityIdsUnscoped } = await import('../src/unsafe');
      const both = [communityAId, communityBId].sort((a, b) => a - b);

      await expect(findManagedCommunityIdsUnscoped(pmUserId, 2)).resolves.toEqual(both);
      await expect(findManagedCommunityIdsUnscoped(pmUserId, 1)).resolves.toEqual([both[0]]);
    });

    it('counts a manager of one community as one, ignoring where they are a resident', async () => {
      const { findManagedCommunityIdsUnscoped } = await import('../src/unsafe');
      await expect(findManagedCommunityIdsUnscoped(mixedRoleUserId, 2)).resolves.toEqual([communityAId]);
    });

    it('finds nothing for a resident', async () => {
      const { findManagedCommunityIdsUnscoped } = await import('../src/unsafe');
      await expect(findManagedCommunityIdsUnscoped(outsiderUserId, 2)).resolves.toEqual([]);
    });

    it('sees an Add Community checkout only while it is open or being set up', async () => {
      const { hasOpenAddCommunityCheckoutUnscoped } = await import('../src/unsafe');
      const userId = randomUUID();
      const hour = 60 * 60 * 1000;
      const row = (
        tag: string,
        o: { status: string; kind?: string; expiresAt?: Date | null; authUserId?: string },
      ) => ({
        signupRequestId: `it-${tag}-${randomUUID()}`,
        authUserId: o.authUserId ?? userId,
        primaryContactName: 'PM Admin',
        email: 'pm-add@placeholder.local',
        emailNormalized: `it-${tag}-${randomUUID()}@placeholder.local`,
        communityName: `Checkout ${tag}`,
        address: '1 Main St, Miami, FL 33101',
        county: 'FL',
        unitCount: 30,
        communityType: 'condo_718' as const,
        planKey: 'essentials',
        candidateSlug: `it-${tag}-${randomUUID().slice(0, 8)}`,
        termsAcceptedAt: new Date(),
        status: o.status,
        expiresAt: o.expiresAt === undefined ? new Date(Date.now() + hour) : o.expiresAt,
        payload: { kind: o.kind ?? 'add_to_group' },
      });
      const check = () => hasOpenAddCommunityCheckoutUnscoped(userId);

      try {
        // Not open: finished, expired, past its expiry, a public signup, a row
        // with no expiry (written before every row had one), someone else's.
        await db.insert(schema.pendingSignups).values([
          row('done', { status: 'completed' }),
          row('expired', { status: 'expired' }),
          row('stale', { status: 'checkout_started', expiresAt: new Date(Date.now() - hour) }),
          row('public', { status: 'checkout_started', kind: 'public_signup' }),
          row('noexpiry', { status: 'checkout_started', expiresAt: null }),
          row('other', { status: 'checkout_started', authUserId: randomUUID() }),
        ]);
        await expect(check()).resolves.toBe(false);

        await db.insert(schema.pendingSignups).values(row('paid', { status: 'payment_completed' }));
        await expect(check()).resolves.toBe(true);
      } finally {
        await db
          .delete(schema.pendingSignups)
          .where(and(like(schema.pendingSignups.signupRequestId, 'it-%'), like(schema.pendingSignups.communityName, 'Checkout %')));
      }
    });

    it('leaves out a deleted community', async () => {
      const { findManagedCommunityIdsUnscoped } = await import('../src/unsafe');
      await expect(findManagedCommunityIdsUnscoped(deletedOnlyPmUserId, 2)).resolves.toEqual([communityCId]);

      await db.update(communities).set({ deletedAt: new Date() }).where(eq(communities.id, communityCId));
      try {
        await expect(findManagedCommunityIdsUnscoped(deletedOnlyPmUserId, 2)).resolves.toEqual([]);
      } finally {
        await db
          .update(communities)
          .set({ deletedAt: null })
          .where(and(eq(communities.id, communityCId), eq(communities.slug, COMMUNITY_C_SLUG)));
      }
    });
  });

  it('returns only communities where PM user has property_manager_admin role', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');

    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const ids = rows.map((row) => row.communityId).sort((a, b) => a - b);

    expect(ids).toEqual([communityAId, communityBId]);
    expect(rows.every((row) => row.communityId !== communityCId)).toBe(true);
  });

  it('returns aggregated metrics for residents, units, maintenance, and compliance', async () => {
    await db.insert(units).values([
      { communityId: communityAId, unitNumber: '101' },
      { communityId: communityAId, unitNumber: '102' },
      { communityId: communityBId, unitNumber: '201' },
    ]);

    await db.insert(maintenanceRequests).values([
      {
        communityId: communityAId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Leak A',
        description: 'Leak description',
        status: 'open',
        priority: 'normal',
      },
      {
        communityId: communityAId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Leak B',
        description: 'Leak description',
        status: 'in_progress',
        priority: 'high',
      },
      {
        communityId: communityBId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Leak C',
        description: 'Leak description',
        status: 'closed',
        priority: 'low',
      },
    ]);

    await db.insert(complianceChecklistItems).values([
      {
        communityId: communityAId,
        templateKey: 'test_pm_portfolio_item_a',
        title: 'Checklist A',
        category: 'governing_documents',
        documentId: null,
      },
      {
        communityId: communityBId,
        templateKey: 'test_pm_portfolio_item_b',
        title: 'Checklist B',
        category: 'governing_documents',
        documentId: null,
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);

    const rowA = rows.find((row) => row.communityId === communityAId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowA).toBeDefined();
    expect(rowA!.residentCount).toBe(1);
    expect(rowA!.totalUnits).toBe(2);
    expect(rowA!.openMaintenanceRequests).toBe(2);

    expect(rowB).toBeDefined();
    expect(rowB!.totalUnits).toBe(1);
    expect(rowB!.openMaintenanceRequests).toBe(0);
  });

  it('counts submitted and acknowledged requests as open work (P3-50 lifecycle)', async () => {
    await db.insert(maintenanceRequests).values([
      {
        communityId: communityAId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Submitted request',
        description: 'New submission',
        status: 'submitted',
        priority: 'normal',
      },
      {
        communityId: communityAId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Acknowledged request',
        description: 'Acknowledged',
        status: 'acknowledged',
        priority: 'normal',
      },
      {
        communityId: communityAId,
        unitId: null,
        submittedById: submittedByUserId,
        title: 'Resolved request',
        description: 'Done',
        status: 'resolved',
        priority: 'low',
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);

    expect(rowA).toBeDefined();
    // submitted + acknowledged count as open work; resolved does not
    expect(rowA!.openMaintenanceRequests).toBe(2);
  });

  it('returns empty array for users without PM portfolio role', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(outsiderUserId);
    expect(rows).toEqual([]);
  });

  it('a resident (owner or tenant) in several communities is not a PM anywhere', async () => {
    const { isPmAdminInAnyCommunity, findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    await expect(isPmAdminInAnyCommunity(submittedByUserId)).resolves.toBe(false);
    await expect(findManagedCommunitiesPortfolioUnscoped(submittedByUserId)).resolves.toEqual([]);
  });

  it('a PM of one community sees no community where they are only a resident', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(mixedRoleUserId);
    expect(rows.map((row) => row.communityId)).toEqual([communityAId]);
  });

  it('does not include soft-deleted communities', async () => {
    await db
      .update(communities)
      .set({ deletedAt: new Date() })
      .where(eq(communities.id, communityBId));

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);

    expect(rows.some((row) => row.communityId === communityBId)).toBe(false);

    await db
      .update(communities)
      .set({ deletedAt: null })
      .where(and(eq(communities.id, communityBId), eq(communities.slug, COMMUNITY_B_SLUG)));
  });

  // --- Occupancy metric tests (P3-45 extension) ---

  it('returns occupiedUnits=0 and occupancyRate=null for condo community', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);

    // Community A is condo_718 — no lease tracking
    expect(rowA).toBeDefined();
    expect(rowA!.occupiedUnits).toBe(0);
    expect(rowA!.occupancyRate).toBeNull();
  });

  it('returns occupiedUnits=0 and occupancyRate=null for apartment with no units', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    // Community B is apartment with no units seeded
    expect(rowB).toBeDefined();
    expect(rowB!.occupiedUnits).toBe(0);
    expect(rowB!.occupancyRate).toBeNull();
  });

  it('computes occupiedUnits and occupancyRate correctly for apartment with active leases', async () => {
    // Seed 4 units for the apartment community
    const insertedUnits = await db
      .insert(units)
      .values([
        { communityId: communityBId, unitNumber: 'B-101' },
        { communityId: communityBId, unitNumber: 'B-102' },
        { communityId: communityBId, unitNumber: 'B-103' },
        { communityId: communityBId, unitNumber: 'B-104' },
      ])
      .returning({ id: units.id });

    const [u1, u2, u3, u4] = insertedUnits;

    // 3 active leases, 1 expired (non-active)
    await db.insert(leases).values([
      {
        communityId: communityBId,
        unitId: u1!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active',
      },
      {
        communityId: communityBId,
        unitId: u2!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active',
      },
      {
        communityId: communityBId,
        unitId: u3!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active',
      },
      {
        communityId: communityBId,
        unitId: u4!.id,
        residentId: submittedByUserId,
        startDate: '2024-01-01',
        endDate: '2024-12-31',
        status: 'expired',
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowB).toBeDefined();
    expect(rowB!.totalUnits).toBe(4);
    expect(rowB!.occupiedUnits).toBe(3); // only 3 active leases
    expect(rowB!.occupancyRate).toBe(75); // round(3/4 * 100) = 75
  });

  it('does not double-count a unit with multiple active leases (uses DISTINCT)', async () => {
    const insertedUnits = await db
      .insert(units)
      .values([
        { communityId: communityBId, unitNumber: 'C-101' },
        { communityId: communityBId, unitNumber: 'C-102' },
      ])
      .returning({ id: units.id });

    const [u1, u2] = insertedUnits;

    // Two active lease rows on the same unit. Date ranges do not overlap because
    // leases_no_overlap_per_unit now rejects overlapping non-deleted leases.
    await db.insert(leases).values([
      {
        communityId: communityBId,
        unitId: u1!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        endDate: '2025-05-31',
        status: 'active',
      },
      {
        communityId: communityBId,
        unitId: u1!.id,
        residentId: submittedByUserId,
        startDate: '2025-06-01',
        status: 'active',
      },
      {
        communityId: communityBId,
        unitId: u2!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active',
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowB).toBeDefined();
    expect(rowB!.totalUnits).toBe(2);
    expect(rowB!.occupiedUnits).toBe(2); // DISTINCT unit_id: 2 unique units
    expect(rowB!.occupancyRate).toBe(100);
  });

  it('excludes soft-deleted leases from occupancy count', async () => {
    const insertedUnits = await db
      .insert(units)
      .values([
        { communityId: communityBId, unitNumber: 'D-101' },
        { communityId: communityBId, unitNumber: 'D-102' },
      ])
      .returning({ id: units.id });

    const [u1, u2] = insertedUnits;

    await db.insert(leases).values([
      {
        communityId: communityBId,
        unitId: u1!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active',
        deletedAt: new Date(), // soft-deleted — should NOT count
      },
      {
        communityId: communityBId,
        unitId: u2!.id,
        residentId: submittedByUserId,
        startDate: '2025-01-01',
        status: 'active', // active and not deleted — should count
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowB).toBeDefined();
    expect(rowB!.occupiedUnits).toBe(1);
    expect(rowB!.occupancyRate).toBe(50); // 1/2 = 50%
  });

  it('filters by communityType=apartment and returns only apartment communities', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId, { communityType: 'apartment' });

    expect(rows.length).toBe(1);
    expect(rows[0]!.communityId).toBe(communityBId);
    expect(rows[0]!.communityType).toBe('apartment');
  });

  it('filters by communityType=condo_718 and excludes apartment', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId, { communityType: 'condo_718' });

    expect(rows.length).toBe(1);
    expect(rows[0]!.communityId).toBe(communityAId);
    expect(rows[0]!.communityType).toBe('condo_718');
  });

  // --- Site onboarding signals (communities-table "Site" pill) ---

  it('defaults siteOnboardingCompletedAt=null and hasUnpublishedSiteDrafts=false', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);

    for (const row of rows) {
      expect(row.siteOnboardingCompletedAt).toBeNull();
      expect(row.hasUnpublishedSiteDrafts).toBe(false);
    }
  });

  it('surfaces siteOnboardingCompletedAt when the wizard has completed', async () => {
    await db
      .update(communities)
      .set({ siteOnboardingCompletedAt: new Date('2026-05-29T10:00:00.000Z') })
      .where(eq(communities.id, communityAId));

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowA!.siteOnboardingCompletedAt).toBeInstanceOf(Date);
    expect(rowA!.siteOnboardingCompletedAt!.toISOString()).toBe('2026-05-29T10:00:00.000Z');
    // Sibling community is unaffected.
    expect(rowB!.siteOnboardingCompletedAt).toBeNull();
  });

  it('surfaces sitePublishedAt, so the portfolio banner says "already live" only of a published site', async () => {
    await db
      .update(communities)
      .set({ sitePublishedAt: new Date('2026-06-01T12:00:00.000Z') })
      .where(eq(communities.id, communityAId));
    await db.update(communities).set({ sitePublishedAt: null }).where(eq(communities.id, communityBId));

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowA!.sitePublishedAt!.toISOString()).toBe('2026-06-01T12:00:00.000Z');
    expect(rowB!.sitePublishedAt).toBeNull();
  });

  it('sets hasUnpublishedSiteDrafts=true only when a non-deleted draft block exists', async () => {
    await db.insert(siteBlocks).values([
      // A: a draft block → counts
      { communityId: communityAId, pageId: homePageAId, blockOrder: 1, blockType: 'hero', isDraft: true },
      // B: a published (is_draft=false) block → does NOT count
      { communityId: communityBId, pageId: homePageBId, blockOrder: 1, blockType: 'hero', isDraft: false, publishedAt: new Date() },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);
    const rowB = rows.find((row) => row.communityId === communityBId);

    expect(rowA!.hasUnpublishedSiteDrafts).toBe(true);
    expect(rowB!.hasUnpublishedSiteDrafts).toBe(false);
  });

  it('excludes soft-deleted draft blocks from hasUnpublishedSiteDrafts', async () => {
    await db.insert(siteBlocks).values([
      { communityId: communityAId, pageId: homePageAId, blockOrder: 1, blockType: 'hero', isDraft: true, deletedAt: new Date() },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    const rows = await findManagedCommunitiesPortfolioUnscoped(pmUserId);
    const rowA = rows.find((row) => row.communityId === communityAId);

    expect(rowA!.hasUnpublishedSiteDrafts).toBe(false);
  });
  it('scores only applicable checklist items, as the community page does (audit S-02)', async () => {
    // A board marks an item not applicable. The community's own compliance
    // page drops it (calculateComplianceStatus -> not_applicable); the PM
    // portfolio counted it as missing, overdue and in the denominator, so the
    // two views made contradictory claims about the same association.
    const [doc] = await db
      .insert(documents)
      .values({
        communityId: communityAId,
        title: 'Declaration',
        filePath: `communities/${communityAId}/documents/declaration.pdf`,
        fileName: 'declaration.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
      })
      .returning({ id: documents.id });
    await db.insert(complianceChecklistItems).values([
      {
        communityId: communityAId,
        templateKey: 'test_pm_portfolio_posted',
        title: 'Posted',
        category: 'governing_documents',
        documentId: doc!.id,
      },
      {
        communityId: communityAId,
        templateKey: 'test_pm_portfolio_not_applicable',
        title: 'Not applicable',
        category: 'governing_documents',
        documentId: null,
        isApplicable: false,
        deadline: new Date('2020-01-01T00:00:00.000Z'),
      },
    ]);

    const { findManagedCommunitiesPortfolioUnscoped, getComplianceStatusReport, getPortfolioDashboard } =
      await import('../src/unsafe');

    const rowA = (await findManagedCommunitiesPortfolioUnscoped(pmUserId)).find(
      (row) => row.communityId === communityAId,
    );
    expect(rowA).toBeDefined();

    const report = await getComplianceStatusReport(pmUserId, [communityAId]);
    expect(report.tableData).toEqual([
      expect.objectContaining({ score: 100, satisfied: 1, overdue: 0, missing: 0 }),
    ]);

    // The KPI is filled by apps/web from the shared rule, never by this SQL.
    const dashboard = await getPortfolioDashboard(pmUserId, { communityType: 'condo_718' });
    expect(dashboard.kpis.complianceScore).toBeNull();
  });

  it('scores the compliance report with the Compliance page rule: a draft file is not met (M-3)', async () => {
    const docBase = { communityId: communityAId, fileSize: 1024, mimeType: 'application/pdf' };
    const [posted, draft] = await db
      .insert(documents)
      .values([
        { ...docBase, title: 'Bylaws', filePath: `communities/${communityAId}/documents/bylaws-m3.pdf`, fileName: 'bylaws-m3.pdf' },
        { ...docBase, title: 'Rules', filePath: `communities/${communityAId}/documents/rules-m3.pdf`, fileName: 'rules-m3.pdf', postedAt: null },
      ])
      .returning({ id: documents.id });
    await db.insert(complianceChecklistItems).values([
      { communityId: communityAId, templateKey: 'test_m3_posted', title: 'Posted', category: 'governing_documents', documentId: posted!.id },
      { communityId: communityAId, templateKey: 'test_m3_draft', title: 'Draft', category: 'governing_documents', documentId: draft!.id },
    ]);

    const { getComplianceStatusReport } = await import('../src/unsafe');
    const report = await getComplianceStatusReport(pmUserId, [communityAId]);

    // "Any linked document counts" read this as 100%.
    expect(report.tableData).toEqual([
      expect.objectContaining({ score: 50, satisfied: 1, missing: 1 }),
    ]);
    expect(report.kpis?.portfolioScore).toBe(50);
  });

  it('a report over no community of its kind does not apply: kpis is null, never a 0', async () => {
    const { getComplianceStatusReport, getOccupancyTrendsReport } = await import('../src/unsafe');

    // Community B is the only apartment; A is a condo.
    const complianceOverApartment = await getComplianceStatusReport(pmUserId, [communityBId]);
    expect(complianceOverApartment).toEqual({ kpis: null, chartData: [], tableData: [] });

    const occupancyOverCondo = await getOccupancyTrendsReport(pmUserId, [communityAId]);
    expect(occupancyOverCondo).toEqual({ kpis: null, chartData: [], tableData: [] });

    // Controls: each report applies once a community of its kind is in it.
    expect((await getOccupancyTrendsReport(pmUserId, [communityBId])).kpis).not.toBeNull();
    expect((await getComplianceStatusReport(pmUserId, [communityAId])).kpis).not.toBeNull();
  });

  it('findPortfolioStatusInputsUnscoped returns facts, live checklist rows and every linked document state', async () => {
    await db
      .update(communities)
      .set({ subscriptionPlan: 'professional', unitCount: 72, branding: { primaryColor: '#1C5A52' } })
      .where(eq(communities.id, communityAId));

    const docBase = {
      communityId: communityAId,
      fileSize: 1024,
      mimeType: 'application/pdf',
    };
    const [posted, draft, deleted] = await db
      .insert(documents)
      .values([
        { ...docBase, title: 'Posted', filePath: `communities/${communityAId}/documents/posted.pdf`, fileName: 'posted.pdf' },
        { ...docBase, title: 'Draft', filePath: `communities/${communityAId}/documents/draft.pdf`, fileName: 'draft.pdf', postedAt: null },
        { ...docBase, title: 'Deleted', filePath: `communities/${communityAId}/documents/deleted.pdf`, fileName: 'deleted.pdf', deletedAt: new Date() },
      ])
      .returning({ id: documents.id });

    await db.insert(complianceChecklistItems).values([
      { communityId: communityAId, templateKey: 'test_status_posted', title: 'Posted', category: 'governing_documents', documentId: posted!.id },
      { communityId: communityAId, templateKey: 'test_status_draft', title: 'Draft', category: 'governing_documents', documentId: draft!.id },
      { communityId: communityAId, templateKey: 'test_status_deleted_doc', title: 'Deleted doc', category: 'governing_documents', documentId: deleted!.id },
      { communityId: communityAId, templateKey: 'test_status_row_deleted', title: 'Row deleted', category: 'governing_documents', deletedAt: new Date() },
      // An apartment's rows are not asked for, so must not come back.
      { communityId: communityBId, templateKey: 'test_status_apartment', title: 'Apartment', category: 'operations' },
    ]);

    const { findPortfolioStatusInputsUnscoped } = await import('../src/unsafe');
    const result = await findPortfolioStatusInputsUnscoped([communityAId, communityBId], [communityAId]);

    expect(result.facts.get(communityAId)).toEqual({
      subscriptionPlan: 'professional',
      unitCount: 72,
      branding: { primaryColor: '#1C5A52' },
    });
    expect(result.facts.has(communityBId)).toBe(true);

    expect(result.checklistRows.map((r) => r.communityId)).toEqual([communityAId, communityAId, communityAId]);
    expect(result.checklistRows.map((r) => r.documentId).sort()).toEqual(
      [posted!.id, draft!.id, deleted!.id].sort(),
    );

    expect(result.documentStates.get(posted!.id)).toEqual({
      communityId: communityAId,
      deletedAt: null,
      isDraft: false,
      postedAt: expect.any(Date),
      receivedAt: null,
    });
    expect(result.documentStates.get(draft!.id)).toEqual({
      communityId: communityAId,
      deletedAt: null,
      isDraft: true,
      postedAt: null,
      receivedAt: null,
    });
    expect(result.documentStates.get(deleted!.id)?.deletedAt).toBeInstanceOf(Date);
  });

  it('findPortfolioStatusInputsUnscoped returns the minutes fields and reads the minutes documents, never across communities (H-5)', async () => {
    const docBase = { fileSize: 1024, mimeType: 'application/pdf' };
    const receivedAt = new Date('2026-10-01T23:59:59.999Z');
    const [minutesDoc] = await db
      .insert(documents)
      .values({
        ...docBase,
        communityId: communityAId,
        title: 'Minutes',
        filePath: `communities/${communityAId}/documents/minutes.pdf`,
        fileName: 'minutes.pdf',
        receivedAt,
      })
      .returning({ id: documents.id });
    // A document in ANOTHER community, wrongly named by community A's meeting.
    const [foreignDoc] = await db
      .insert(documents)
      .values({
        ...docBase,
        communityId: communityBId,
        title: 'Foreign',
        filePath: `communities/${communityBId}/documents/foreign.pdf`,
        fileName: 'foreign.pdf',
      })
      .returning({ id: documents.id });

    const minutesApprovedAt = new Date('2026-10-20T12:00:00.000Z');
    await db.insert(meetings).values([
      {
        communityId: communityAId,
        title: 'Board',
        meetingType: 'board',
        startsAt: new Date('2026-09-15T22:00:00.000Z'),
        location: 'Clubhouse',
        minutesApprovedAt,
        minutesDocumentId: minutesDoc!.id,
      },
      {
        communityId: communityAId,
        title: 'Board 2',
        meetingType: 'board',
        startsAt: new Date('2026-10-15T22:00:00.000Z'),
        location: 'Clubhouse',
        minutesDocumentId: foreignDoc!.id,
      },
    ]);

    const { findPortfolioStatusInputsUnscoped } = await import('../src/unsafe');
    const result = await findPortfolioStatusInputsUnscoped(
      [communityAId, communityBId],
      [communityAId],
      new Date('2026-01-01T00:00:00.000Z'),
    );

    expect(result.noticeMeetings.get(communityAId)).toEqual([
      expect.objectContaining({ title: 'Board', minutesApprovedAt, minutesDocumentId: minutesDoc!.id }),
      expect.objectContaining({ title: 'Board 2', minutesApprovedAt: null, minutesDocumentId: foreignDoc!.id }),
    ]);
    expect(result.documentStates.get(minutesDoc!.id)).toEqual({
      communityId: communityAId,
      deletedAt: null,
      isDraft: false,
      postedAt: expect.any(Date),
      receivedAt,
    });
    // Read only within the checklist communities: the foreign document is not.
    expect(result.documentStates.has(foreignDoc!.id)).toBe(false);

    const { documentStatesFor } = await import('../src/unsafe');
    expect([...documentStatesFor(result, communityAId).keys()]).toEqual([minutesDoc!.id]);
    expect(documentStatesFor(result, communityBId).size).toBe(0);
  });

  it('findPortfolioStatusInputsUnscoped returns the notice-rule flags and each meeting\'s own attachment times (H-4)', async () => {
    const [doc] = await db
      .insert(documents)
      .values({
        communityId: communityAId,
        title: 'Proposed amendment',
        filePath: `communities/${communityAId}/documents/amendment.pdf`,
        fileName: 'amendment.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
      })
      .returning({ id: documents.id });
    const inserted = await db
      .insert(meetings)
      .values([
        {
          communityId: communityAId,
          title: 'Assessment board',
          meetingType: 'board',
          startsAt: new Date('2026-09-15T22:00:00.000Z'),
          location: 'Clubhouse',
          considersSpecialAssessment: true,
        },
        {
          communityId: communityAId,
          title: 'Annual',
          meetingType: 'annual',
          startsAt: new Date('2026-10-15T22:00:00.000Z'),
          location: 'Clubhouse',
          considersUseRuleChange: true,
        },
      ])
      .returning({ id: meetings.id, title: meetings.title });
    const annualId = inserted.find((m) => m.title === 'Annual')!.id;
    const attachedAt = new Date('2026-10-12T15:00:00.000Z');
    await db.insert(meetingDocuments).values({ communityId: communityAId, meetingId: annualId, documentId: doc!.id, attachedAt });

    const { findPortfolioStatusInputsUnscoped } = await import('../src/unsafe');
    const result = await findPortfolioStatusInputsUnscoped(
      [communityAId, communityBId],
      [communityAId],
      new Date('2026-01-01T00:00:00.000Z'),
    );

    expect(result.noticeMeetings.get(communityAId)).toEqual([
      expect.objectContaining({
        title: 'Assessment board',
        considersSpecialAssessment: true,
        considersUseRuleChange: false,
        documentsAttachedAt: [],
      }),
      expect.objectContaining({
        title: 'Annual',
        considersSpecialAssessment: false,
        considersUseRuleChange: true,
        documentsAttachedAt: [attachedAt],
      }),
    ]);
  });

  it('findPortfolioStatusInputsUnscoped reads nothing for an empty set', async () => {
    const { findPortfolioStatusInputsUnscoped } = await import('../src/unsafe');
    const result = await findPortfolioStatusInputsUnscoped([], []);
    expect(result.facts.size).toBe(0);
    expect(result.checklistRows).toEqual([]);
  });

  it('treats % and _ in a search literally', async () => {
    const { findManagedCommunitiesPortfolioUnscoped } = await import('../src/unsafe');
    // As a wildcard "_" matches any one character, so "PM Portfolio_A" would
    // match the name "PM Portfolio A". Literally it matches neither the name
    // nor the slug (the slug has no space).
    expect(await findManagedCommunitiesPortfolioUnscoped(pmUserId, { search: 'PM Portfolio_A' })).toEqual([]);
    expect(await findManagedCommunitiesPortfolioUnscoped(pmUserId, { search: '%' })).toEqual([]);
    const literal = await findManagedCommunitiesPortfolioUnscoped(pmUserId, { search: '__test_pm_portfolio_a' });
    expect(literal.map((r) => r.communityId)).toEqual([communityAId]);
  });

  it('getPortfolioDashboard returns every row when unpaginated', async () => {
    const { getPortfolioDashboard } = await import('../src/unsafe');
    const paged = await getPortfolioDashboard(pmUserId, { limit: 1 });
    expect(paged.communities).toHaveLength(1);
    const all = await getPortfolioDashboard(pmUserId, { limit: 1, unpaginated: true });
    expect(all.communities.map((r) => r.communityId).sort()).toEqual([communityAId, communityBId].sort());
  });
});
