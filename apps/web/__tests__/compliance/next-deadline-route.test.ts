/**
 * Route unit tests — `GET /api/v1/compliance/next-deadline`.
 *
 * Gates, in order: authenticated, effective community (runner), membership,
 * hasCompliance, compliance:read, manager-or-board-owner, entitlement. The
 * route is read-only: it never completes an onboarding step or writes an
 * audit entry. The role gate is REAL (isAdminRole / hasBoardDesignation); the
 * rest of the chain is mocked so each gate can be isolated.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ForbiddenError } from '../../src/lib/api/errors/ForbiddenError';
import { UnauthorizedError } from '../../src/lib/api/errors/UnauthorizedError';
import { AppError } from '../../src/lib/api/errors/AppError';

const {
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  requirePermissionMock,
  requireEntitledMock,
  loadNextDeadlineMock,
  tryAutoCompleteMock,
  logAuditEventMock,
} = vi.hoisted(() => ({
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  requireEntitledMock: vi.fn(),
  loadNextDeadlineMock: vi.fn(),
  tryAutoCompleteMock: vi.fn(),
  logAuditEventMock: vi.fn(),
}));

vi.mock('@propertypro/db', () => ({ logAuditEvent: logAuditEventMock }));
vi.mock('@/lib/api/auth', () => ({ requireAuthenticatedUserId: requireAuthenticatedUserIdMock }));
vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));
vi.mock('@/lib/db/access-control', () => ({ requirePermission: requirePermissionMock }));
vi.mock('@/lib/middleware/read-entitlement-guard', () => ({
  requireEntitledForAdminRead: requireEntitledMock,
}));
vi.mock('@/lib/compliance/load-next-deadline', () => ({ loadNextDeadline: loadNextDeadlineMock }));
vi.mock('@/lib/services/onboarding-checklist-service', () => ({
  tryAutoComplete: tryAutoCompleteMock,
}));

import { GET } from '../../src/app/api/v1/compliance/next-deadline/route';

const COMMUNITY_ID = 42;

function membership(over: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    communityId: COMMUNITY_ID,
    role: 'property_manager',
    communityType: 'condo_718',
    timezone: 'America/New_York',
    isUnitOwner: false,
    isAdmin: true,
    designation: null,
    ...over,
  };
}

function request(query = `communityId=${COMMUNITY_ID}`, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost/api/v1/compliance/next-deadline?${query}`, { headers });
}

const ITEM_PAYLOAD = {
  applies: true,
  state: 'item' as const,
  more: 2,
  item: {
    kind: 'record' as const,
    id: 7,
    title: 'Annual budget',
    state: 'overdue' as const,
    dueAt: '2026-11-01T00:00:00.000Z',
  },
};

function expectNoLoad() {
  expect(loadNextDeadlineMock).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  requireAuthenticatedUserIdMock.mockResolvedValue('user-1');
  requireCommunityMembershipMock.mockResolvedValue(membership());
  requirePermissionMock.mockReturnValue(undefined);
  requireEntitledMock.mockResolvedValue(undefined);
  loadNextDeadlineMock.mockResolvedValue(ITEM_PAYLOAD);
});

describe('GET /api/v1/compliance/next-deadline', () => {
  it('401 when unauthenticated, and no later gate or read runs', async () => {
    requireAuthenticatedUserIdMock.mockRejectedValue(new UnauthorizedError());
    const res = await GET(request());
    expect(res.status).toBe(401);
    expect(requireCommunityMembershipMock).not.toHaveBeenCalled();
    expectNoLoad();
  });

  it('404 when the x-community-id header disagrees with the query', async () => {
    const res = await GET(request(`communityId=${COMMUNITY_ID}`, { 'x-community-id': '99' }));
    expect(res.status).toBe(404);
    expectNoLoad();
  });

  it('400 on a missing communityId', async () => {
    const res = await GET(request(''));
    expect(res.status).toBe(400);
    expectNoLoad();
  });

  it('403 for an apartment community (no compliance feature)', async () => {
    requireCommunityMembershipMock.mockResolvedValue(membership({ communityType: 'apartment' }));
    const res = await GET(request());
    expect(res.status).toBe(403);
    expect(requirePermissionMock).not.toHaveBeenCalled();
    expectNoLoad();
  });

  it('403 when requirePermission refuses', async () => {
    requirePermissionMock.mockImplementation(() => {
      throw new ForbiddenError('no');
    });
    const res = await GET(request());
    expect(res.status).toBe(403);
    expect(requireEntitledMock).not.toHaveBeenCalled();
    expectNoLoad();
  });

  it.each([
    ['a tenant', { role: 'resident', isUnitOwner: false, isAdmin: false, designation: null }],
    [
      'a tenant with a board seat',
      { role: 'resident', isUnitOwner: false, isAdmin: false, designation: 'board_member' },
    ],
    ['a unit owner without a seat', { role: 'resident', isUnitOwner: true, isAdmin: false, designation: null }],
  ])('403 for %s, before the entitlement check', async (_name, over) => {
    requireCommunityMembershipMock.mockResolvedValue(membership(over));
    const res = await GET(request());
    expect(res.status).toBe(403);
    expect(requireEntitledMock).not.toHaveBeenCalled();
    expectNoLoad();
  });

  it('403 when the community has lapsed (entitlement refuses a manager)', async () => {
    requireEntitledMock.mockRejectedValue(
      new AppError('lapsed', 403, 'SUBSCRIPTION_REQUIRED', {}),
    );
    const res = await GET(request());
    expect(res.status).toBe(403);
    expectNoLoad();
  });

  it.each([
    ['a property manager', {}],
    ['a root manager', { role: 'root_manager' }],
    ['an owner with a board_member seat', { role: 'resident', isUnitOwner: true, isAdmin: false, designation: 'board_member' }],
    ['an owner with a board_president seat', { role: 'resident', isUnitOwner: true, isAdmin: false, designation: 'board_president' }],
  ])('200 for %s, with the href built server-side', async (_name, over) => {
    requireCommunityMembershipMock.mockResolvedValue(membership(over));
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        ...ITEM_PAYLOAD,
        item: { ...ITEM_PAYLOAD.item, href: `/communities/${COMMUNITY_ID}/compliance` },
      },
    });
    expect(requirePermissionMock).toHaveBeenCalledWith(
      expect.objectContaining(membership(over)),
      'compliance',
      'read',
    );
    expect(requireEntitledMock).toHaveBeenCalledWith(COMMUNITY_ID, expect.anything());
    expect(loadNextDeadlineMock).toHaveBeenCalledWith(
      expect.objectContaining({
        communityId: COMMUNITY_ID,
        communityType: 'condo_718',
        timeZone: 'America/New_York',
        now: expect.any(Date),
      }),
    );
  });

  it('points a meeting notice at the meeting', async () => {
    loadNextDeadlineMock.mockResolvedValue({
      ...ITEM_PAYLOAD,
      item: { ...ITEM_PAYLOAD.item, kind: 'meeting_notice', id: 5 },
    });
    const body = await (await GET(request())).json();
    expect(body.data.item.href).toBe(`/meetings/5?communityId=${COMMUNITY_ID}`);
  });

  it('gate order: membership, permission, role gate, entitlement, then the read', async () => {
    const order: string[] = [];
    requireAuthenticatedUserIdMock.mockImplementation(async () => (order.push('auth'), 'user-1'));
    requireCommunityMembershipMock.mockImplementation(async () => (order.push('membership'), membership()));
    requirePermissionMock.mockImplementation(() => void order.push('permission'));
    requireEntitledMock.mockImplementation(async () => void order.push('entitled'));
    loadNextDeadlineMock.mockImplementation(async () => (order.push('load'), ITEM_PAYLOAD));
    await GET(request());
    expect(order).toEqual(['auth', 'membership', 'permission', 'entitled', 'load']);
  });

  it('answers applies:false with no item below the size threshold', async () => {
    loadNextDeadlineMock.mockResolvedValue({ applies: false, state: 'quiet', more: 0, item: null });
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ applies: false, state: 'quiet', more: 0, item: null });
  });

  it('a failed read is a 500, never nothing_due', async () => {
    loadNextDeadlineMock.mockRejectedValue(new Error('meetings read failed'));
    const res = await GET(request());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('nothing_due');
  });

  it('carries no field beyond the contract (a stray loader field is dropped, not leaked)', async () => {
    loadNextDeadlineMock.mockResolvedValue({
      ...ITEM_PAYLOAD,
      item: { ...ITEM_PAYLOAD.item, secret: 'x', documentId: 9 },
      extra: true,
    });
    const res = await GET(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(Object.keys(body.data).sort()).toEqual(['applies', 'item', 'more', 'state']);
    expect(Object.keys(body.data.item).sort()).toEqual(['dueAt', 'href', 'id', 'kind', 'state', 'title']);
  });

  it('never completes an onboarding step and never audits', async () => {
    await GET(request());
    expect(tryAutoCompleteMock).not.toHaveBeenCalled();
    expect(logAuditEventMock).not.toHaveBeenCalled();
  });
});
