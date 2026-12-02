/**
 * GET /api/v1/compliance/next-deadline (db-backed integration).
 *
 * The top bar's "Next deadline" route, against a real database with the real
 * membership, permission and tenant-scoping code (no file-local mocks).
 *
 *   1. A manager and a board-seated unit owner of a condo get 200 and a body the
 *      contract accepts.
 *   2. A member of community A asking for community B is refused.
 *   3. A tenant is refused (403).
 *   4. The call does not complete the board's `check_compliance` onboarding
 *      step. That is the reason the route exists apart from GET /compliance;
 *      a positive control shows GET /compliance DOES complete it, so "still
 *      open" is observable here and not an artifact of a step that never moves.
 */
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOARD_DESIGNATIONS } from '@propertypro/shared';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import { MULTI_TENANT_USERS, type MultiTenantUserFixture } from '../fixtures/multi-tenant-users';
import {
  type TestKitState,
  initTestKit,
  seedCommunities,
  seedUsers,
  teardownTestKit,
  requireCommunity,
  requireUser,
  setActor,
  apiUrl,
  jsonRequest,
  parseJson,
  requireDatabaseUrlInCI,
  getDescribeDb,
} from './helpers/multi-tenant-test-kit';

requireDatabaseUrlInCI('Next deadline integration tests');

const describeDb = getDescribeDb();

type NextDeadlineRoute = typeof import('../../src/app/api/v1/compliance/next-deadline/route');
type ComplianceRoute = typeof import('../../src/app/api/v1/compliance/route');

let state: TestKitState | null = null;
let nextDeadlineRoute: NextDeadlineRoute | null = null;
let complianceRoute: ComplianceRoute | null = null;

function requireState(): TestKitState {
  if (!state) throw new Error('Test state not initialized');
  return state;
}

// The kit's fixtures have no unit owner with a board seat; this one reuses the
// `residentA` key (a board member who is NOT an owner in the shared fixtures)
// as a resident who owns a unit and holds the seat.
const SEATED_OWNER: MultiTenantUserFixture = {
  key: 'residentA',
  communityKey: 'communityA',
  role: 'resident',
  isUnitOwner: true,
  displayTitle: 'Board Member',
  designation: BOARD_DESIGNATIONS[1],
  emailPrefix: 'nd-seated-owner-a',
  fullName: 'Next Deadline Seated Owner A',
};

function ask(communityId: number): NextRequest {
  return new NextRequest(apiUrl(`/api/v1/compliance/next-deadline?communityId=${communityId}`));
}

async function checkComplianceCompletedAt(userKey: 'residentA'): Promise<Date | null | 'no-row'> {
  const kit = requireState();
  const user = requireUser(kit, userKey);
  const { getChecklistItems } = await import('../../src/lib/services/onboarding-checklist-service');
  const rows = await getChecklistItems(user.communityId, user.id);
  const row = rows.find((r) => r.itemKey === 'check_compliance');
  return row ? row.completedAt : 'no-row';
}

describeDb('next deadline route (db-backed integration)', () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) return;

    state = await initTestKit();
    const communityA = MULTI_TENANT_COMMUNITIES.find((c) => c.key === 'communityA');
    const communityB = MULTI_TENANT_COMMUNITIES.find((c) => c.key === 'communityB');
    if (!communityA || !communityB) throw new Error('Required community fixtures not found');
    await seedCommunities(state, [communityA, communityB]);

    const needed = new Set(['actorA', 'actorB', 'tenantA']);
    await seedUsers(state, [
      ...MULTI_TENANT_USERS.filter((u) => needed.has(u.key)),
      SEATED_OWNER,
    ]);

    // The seated owner's board checklist, as onboarding would create it.
    const owner = requireUser(state, 'residentA');
    const { createChecklistItems } = await import('../../src/lib/services/onboarding-checklist-service');
    await createChecklistItems(owner.communityId, owner.id, {
      role: 'resident',
      designation: BOARD_DESIGNATIONS[1],
      communityType: 'condo_718',
      isUnitOwner: true,
    });

    nextDeadlineRoute = await import('../../src/app/api/v1/compliance/next-deadline/route');
    complianceRoute = await import('../../src/app/api/v1/compliance/route');
  });

  afterAll(async () => {
    if (state) await teardownTestKit(state);
  });

  it('answers a manager with 200 and a body that matches the contract', async () => {
    const kit = requireState();
    setActor(kit, 'actorA');
    const communityA = requireCommunity(kit, 'communityA');

    const res = await nextDeadlineRoute!.GET(ask(communityA.id));
    expect(res.status).toBe(200);
    const json = await parseJson<{ data: unknown }>(res);
    const { nextDeadlineResponseSchema } = await import(
      '../../src/app/api/v1/compliance/next-deadline/contract'
    );
    const parsed = nextDeadlineResponseSchema.safeParse(json.data);
    expect(parsed.success, JSON.stringify(json)).toBe(true);
  });

  it('answers a board-seated unit owner with 200 and a body that matches the contract', async () => {
    const kit = requireState();
    setActor(kit, 'residentA');
    const communityA = requireCommunity(kit, 'communityA');

    const res = await nextDeadlineRoute!.GET(ask(communityA.id));
    expect(res.status).toBe(200);
    const json = await parseJson<{ data: unknown }>(res);
    const { nextDeadlineResponseSchema } = await import(
      '../../src/app/api/v1/compliance/next-deadline/contract'
    );
    expect(nextDeadlineResponseSchema.safeParse(json.data).success, JSON.stringify(json)).toBe(true);
  });

  it('refuses a member of community A who asks for community B', async () => {
    const kit = requireState();
    setActor(kit, 'actorA');
    const communityB = requireCommunity(kit, 'communityB');

    const res = await nextDeadlineRoute!.GET(ask(communityB.id));
    expect([403, 404]).toContain(res.status);
  });

  it('refuses a tenant with 403', async () => {
    const kit = requireState();
    setActor(kit, 'tenantA');
    const communityA = requireCommunity(kit, 'communityA');

    const res = await nextDeadlineRoute!.GET(ask(communityA.id));
    expect(res.status).toBe(403);
  });

  it('does not complete the board check_compliance step, while GET /compliance does', async () => {
    const kit = requireState();
    const communityA = requireCommunity(kit, 'communityA');

    // A checklist must exist or GET /compliance would not even try to complete the step.
    setActor(kit, 'actorA');
    const generated = await complianceRoute!.POST(
      jsonRequest(apiUrl('/api/v1/compliance'), 'POST', { communityId: communityA.id }),
    );
    expect(generated.status).toBe(200);

    const before = await checkComplianceCompletedAt('residentA');
    expect(before, 'the seated owner has a check_compliance row, still open').toBeNull();

    setActor(kit, 'residentA');
    const res = await nextDeadlineRoute!.GET(ask(communityA.id));
    expect(res.status).toBe(200);
    // The completion elsewhere is fire-and-forget; give any such write time to land.
    await new Promise((r) => setTimeout(r, 750));
    const after = await checkComplianceCompletedAt('residentA');
    expect(after, 'next-deadline leaves check_compliance open').toBeNull();

    // Positive control: the sibling route completes it, so the read above can see a change.
    const list = await complianceRoute!.GET(
      new NextRequest(apiUrl(`/api/v1/compliance?communityId=${communityA.id}`)),
    );
    expect(list.status).toBe(200);
    let completed: Date | null | 'no-row' = null;
    for (let i = 0; i < 20 && completed === null; i++) {
      await new Promise((r) => setTimeout(r, 250));
      completed = await checkComplianceCompletedAt('residentA');
    }
    expect(completed, 'GET /compliance completes the step').toBeInstanceOf(Date);
  });
});
