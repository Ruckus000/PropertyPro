/**
 * Welcome page: already-welcomed redirect tests.
 *
 * Reaching /welcome a second time (after the onboarding checklist has been
 * populated) must redirect to the tenant-scoped dashboard. Without the
 * communityId query param, /dashboard bounces users to /select-community
 * or /dashboard/overview, so the scoped redirect is required to keep
 * returning users inside their current community context.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  requirePageAuthenticatedUserMock,
  requirePageCommunityMembershipMock,
  resolveCommunityContextMock,
  hasChecklistItemsMock,
  redirectMock,
  welcomeScreenMock,
  selectFromMock,
  listActorUnitIdsMock,
  loadChecklistWithStatusMock,
} = vi.hoisted(() => ({
  requirePageAuthenticatedUserMock: vi.fn(),
  requirePageCommunityMembershipMock: vi.fn(),
  resolveCommunityContextMock: vi.fn(),
  hasChecklistItemsMock: vi.fn(),
  redirectMock: vi.fn(),
  welcomeScreenMock: vi.fn(() => null),
  selectFromMock: vi.fn(async (_table?: unknown, ..._rest: unknown[]): Promise<unknown[]> => []),
  listActorUnitIdsMock: vi.fn(async (): Promise<number[]> => []),
  loadChecklistWithStatusMock: vi.fn(async (): Promise<unknown[]> => []),
}));

vi.mock('@/lib/compliance/load-checklist-with-status', () => ({
  loadChecklistWithStatus: loadChecklistWithStatusMock,
}));

class RedirectError extends Error {
  constructor(url: string) { super(`NEXT_REDIRECT:${url}`); }
}

vi.mock('next/navigation', () => ({
  redirect: (...args: unknown[]) => {
    redirectMock(...args);
    throw new RedirectError(String(args[0]));
  },
}));

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: (_key: string) => null,
  })),
}));

vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUser: requirePageAuthenticatedUserMock,
}));

vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: requirePageCommunityMembershipMock,
}));

vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolveCommunityContext: resolveCommunityContextMock,
  resolvePageCommunityContext: resolveCommunityContextMock,
}));

vi.mock('@/lib/tenant/community-resolution', () => ({
  toUrlSearchParams: vi.fn(() => new URLSearchParams()),
}));

vi.mock('@/lib/services/onboarding-checklist-service', () => ({
  hasChecklistItems: hasChecklistItemsMock,
  getItemKeysForRole: vi.fn(() => []),
  CHECKLIST_DISPLAY: {},
}));

vi.mock('@propertypro/db', () => ({
  announcements: {},
  complianceChecklistItems: { documentId: {}, isApplicable: {}, deletedAt: {} },
  units: { id: {}, ownerUserId: {}, unitNumber: {}, building: {}, floor: {} },
  createScopedClient: vi.fn(() => ({
    query: vi.fn(async () => []),
    selectFrom: selectFromMock,
  })),
}));

vi.mock('@/lib/units/actor-units', () => ({
  listActorUnitIds: listActorUnitIdsMock,
}));

vi.mock('@propertypro/db/filters', () => ({
  eq: vi.fn((col: unknown, val: unknown) => ({ col, val })),
  isNull: vi.fn(),
}));

vi.mock('@/lib/api/branding', () => ({
  getBrandingForCommunity: vi.fn(async () => null),
}));

vi.mock('@/lib/announcements/read-visibility', () => ({
  filterVisibleAnnouncements: vi.fn(async () => ({ rows: [] })),
  getAnnouncementCommunityContext: vi.fn(() => ({})),
}));

vi.mock('@/components/onboarding/welcome-screen', () => ({
  WelcomeScreen: welcomeScreenMock,
}));

import { complianceChecklistItems, units } from '@propertypro/db';
import WelcomePage from '../../../src/app/(authenticated)/welcome/page';

describe('WelcomePage redirect behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveCommunityContextMock.mockReturnValue({ communityId: 42 });
    requirePageAuthenticatedUserMock.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      phone: null,
      fullName: 'Test User',
      user_metadata: { full_name: 'Test User' },
    });
    requirePageCommunityMembershipMock.mockResolvedValue({
      userId: 'user-1',
      communityId: 42,
      role: 'resident',
      isAdmin: false,
      isUnitOwner: true,
      displayTitle: 'Owner',
      communityType: 'condo_718',
      communityName: 'Sunset Condos',
      city: 'Miami',
      state: 'FL',
      designation: null,
    });
  });

  it('redirects already-welcomed users to the dashboard with communityId', async () => {
    hasChecklistItemsMock.mockResolvedValue(true);

    await expect(
      WelcomePage({ searchParams: Promise.resolve({ communityId: '42' }) }),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(redirectMock).toHaveBeenCalledWith('/dashboard?communityId=42');
  });
});

describe('WelcomePage role/designation prop passing', () => {
  const baseManagerMembership = {
    userId: 'user-1',
    communityId: 42,
    role: 'property_manager',
    isAdmin: true,
    isUnitOwner: false,
    displayTitle: 'Manager',
    communityType: 'condo_718',
    communityName: 'Sunset Condos',
    city: 'Miami',
    state: 'FL',
    presetKey: undefined as string | undefined,
    designation: null as string | null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    resolveCommunityContextMock.mockReturnValue({ communityId: 42 });
    requirePageAuthenticatedUserMock.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      phone: null,
      fullName: 'Test User',
      user_metadata: { full_name: 'Test User' },
    });
    hasChecklistItemsMock.mockResolvedValue(false);
  });

  async function renderWithMembership(
    overrides: Partial<typeof baseManagerMembership>,
  ): Promise<{ role: string; designation: string | null; isUnitOwner: boolean }> {
    requirePageCommunityMembershipMock.mockResolvedValue({
      ...baseManagerMembership,
      ...overrides,
    });
    const element = (await WelcomePage({
      searchParams: Promise.resolve({ communityId: '42' }),
    })) as unknown as {
      type: unknown;
      props: { role: string; designation: string | null; isUnitOwner: boolean };
    };
    expect(element.type).toBe(welcomeScreenMock);
    return {
      role: element.props.role,
      designation: element.props.designation,
      isUnitOwner: element.props.isUnitOwner,
    };
  }

  it('passes the v3 role and designation straight through (board_president)', async () => {
    const props = await renderWithMembership({
      role: 'manager',
      designation: 'board_president',
    });
    expect(props.role).toBe('manager');
    expect(props.designation).toBe('board_president');
  });

  it('passes the board_member designation straight through', async () => {
    const props = await renderWithMembership({
      role: 'manager',
      designation: 'board_member',
    });
    expect(props.role).toBe('manager');
    expect(props.designation).toBe('board_member');
  });

  it('passes a property_manager with no designation through unchanged', async () => {
    const props = await renderWithMembership({
      role: 'property_manager',
      designation: null,
    });
    expect(props.role).toBe('property_manager');
    expect(props.designation).toBeNull();
  });

  it('passes resident role + isUnitOwner through unchanged', async () => {
    const props = await renderWithMembership({
      role: 'resident',
      designation: null,
      isUnitOwner: true,
    });
    expect(props.role).toBe('resident');
    expect(props.designation).toBeNull();
    expect(props.isUnitOwner).toBe(true);
  });
});

/**
 * The compliance score is gated like GET /api/v1/compliance
 * (`compliance: read`): tenants — and every apartment member — must not get it
 * in their payload, even though the screen never draws it for them.
 */
describe('WelcomePage compliance snapshot gate', () => {
  // Rows as the shared loader returns them: status already derived.
  const CHECKLIST = [
    { documentId: 1, isApplicable: true, status: 'satisfied' },
    { documentId: null, isApplicable: true, status: 'unsatisfied' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    resolveCommunityContextMock.mockReturnValue({ communityId: 42 });
    requirePageAuthenticatedUserMock.mockResolvedValue({ id: 'user-1', fullName: 'Test User' });
    hasChecklistItemsMock.mockResolvedValue(false);
    loadChecklistWithStatusMock.mockResolvedValue(CHECKLIST);
  });

  async function complianceFor(membership: Record<string, unknown>) {
    requirePageCommunityMembershipMock.mockResolvedValue({
      userId: 'user-1',
      communityId: 42,
      communityName: 'Sunset Condos',
      city: 'Miami',
      state: 'FL',
      designation: null,
      ...membership,
    });
    const element = (await WelcomePage({
      searchParams: Promise.resolve({ communityId: '42' }),
    })) as unknown as { props: { compliance: unknown } };
    return element.props.compliance;
  }

  const readCompliance = () => loadChecklistWithStatusMock.mock.calls.length > 0;

  it('never reads or sends the score for a tenant', async () => {
    const compliance = await complianceFor({
      role: 'resident', isUnitOwner: false, communityType: 'condo_718',
    });
    expect(compliance).toEqual({ score: 0, totalItems: 0, satisfiedItems: 0 });
    expect(readCompliance()).toBe(false);
  });

  it('tells the screen whether the viewer may read compliance', async () => {
    const flag = async (membership: Record<string, unknown>) => {
      requirePageCommunityMembershipMock.mockResolvedValue({
        userId: 'user-1', communityId: 42, communityName: 'Sunset Condos', city: 'Miami',
        state: 'FL', designation: null, ...membership,
      });
      const el = (await WelcomePage({ searchParams: Promise.resolve({ communityId: '42' }) })) as unknown as {
        props: { canReadCompliance: boolean };
      };
      return el.props.canReadCompliance;
    };
    expect(await flag({ role: 'resident', isUnitOwner: false, communityType: 'condo_718' })).toBe(false);
    expect(await flag({ role: 'resident', isUnitOwner: true, communityType: 'condo_718' })).toBe(true);
    expect(await flag({ role: 'resident', isUnitOwner: true, communityType: 'apartment' })).toBe(false);
  });

  it('still computes it for a condo owner (control)', async () => {
    const compliance = await complianceFor({
      role: 'resident', isUnitOwner: true, communityType: 'condo_718',
    });
    expect(compliance).toEqual({ score: 50, totalItems: 2, satisfiedItems: 1 });
    expect(loadChecklistWithStatusMock).toHaveBeenCalledWith(42, 'condo_718');
  });

  // Audit F8: the page counted any linked document as satisfied, so a draft
  // (or deleted) document scored here while the compliance page said "not yet".
  it('scores by derived status, so a draft-linked item does not count', async () => {
    loadChecklistWithStatusMock.mockResolvedValue([
      { documentId: 1, isApplicable: true, status: 'satisfied' },
      { documentId: 2, isApplicable: true, status: 'unsatisfied', documentState: 'draft' },
      { documentId: null, isApplicable: false, status: 'not_applicable' },
    ]);
    const compliance = await complianceFor({
      role: 'resident', isUnitOwner: true, communityType: 'condo_718',
    });
    expect(compliance).toEqual({ score: 50, totalItems: 2, satisfiedItems: 1 });
  });
});

/**
 * A tenant's unit is the one assigned on their role (every resident requires
 * one), not a unit they own — the page used to look it up by
 * `units.ownerUserId`, so a tenant never saw theirs.
 */
describe('WelcomePage resident unit', () => {
  const UNIT_7B = { unitNumber: '7B', building: 'North', floor: 7 };

  beforeEach(() => {
    vi.clearAllMocks();
    resolveCommunityContextMock.mockReturnValue({ communityId: 42 });
    requirePageAuthenticatedUserMock.mockResolvedValue({ id: 'tenant-1', fullName: 'Tina Tenant' });
    hasChecklistItemsMock.mockResolvedValue(false);
    requirePageCommunityMembershipMock.mockResolvedValue({
      userId: 'tenant-1', communityId: 42, role: 'resident', isUnitOwner: false,
      communityType: 'apartment', communityName: 'Sunset Ridge', city: 'Tampa', state: 'FL',
      designation: null,
    });
    selectFromMock.mockImplementation(async (table: unknown, _cols: unknown, where: unknown) =>
      table === units && (where as { val?: unknown })?.val === 701 ? [UNIT_7B] : [],
    );
  });

  async function renderedUnit() {
    const element = (await WelcomePage({
      searchParams: Promise.resolve({ communityId: '42' }),
    })) as unknown as { props: { unit: unknown } };
    return element.props.unit;
  }

  it('shows a tenant the unit assigned on their role', async () => {
    listActorUnitIdsMock.mockResolvedValue([701]);
    expect(await renderedUnit()).toEqual(UNIT_7B);
  });

  it('shows no unit when the resident has no unit association (control)', async () => {
    listActorUnitIdsMock.mockResolvedValue([]);
    expect(await renderedUnit()).toBeNull();
  });
});

