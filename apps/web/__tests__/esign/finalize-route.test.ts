/**
 * Route unit tests — `POST /api/v1/esign/submissions/[id]/finalize`.
 *
 * The auth chain mirrors the cancel route: authenticated, demo grace, member,
 * esign write permission, plan feature, then the service.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ForbiddenError } from '../../src/lib/api/errors/ForbiddenError';
import { UnauthorizedError } from '../../src/lib/api/errors/UnauthorizedError';

const {
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  resolveEffectiveCommunityIdMock,
  requireEsignWritePermissionMock,
  assertNotDemoGraceMock,
  requirePlanFeatureMock,
  finalizeSubmissionMock,
} = vi.hoisted(() => ({
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  resolveEffectiveCommunityIdMock: vi.fn(),
  requireEsignWritePermissionMock: vi.fn(),
  assertNotDemoGraceMock: vi.fn(),
  requirePlanFeatureMock: vi.fn(),
  finalizeSubmissionMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));

vi.mock('@/lib/api/tenant-context', () => ({
  resolveEffectiveCommunityId: resolveEffectiveCommunityIdMock,
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignWritePermission: requireEsignWritePermissionMock,
}));

vi.mock('@/lib/middleware/demo-grace-guard', () => ({
  assertNotDemoGrace: assertNotDemoGraceMock,
}));

vi.mock('@/lib/middleware/plan-guard', () => ({
  requirePlanFeature: requirePlanFeatureMock,
}));

vi.mock('@/lib/services/esign-service', () => ({
  finalizeSubmission: finalizeSubmissionMock,
}));

import { POST } from '../../src/app/api/v1/esign/submissions/[id]/finalize/route';

const ADMIN_MEMBERSHIP = {
  userId: 'user-admin-1',
  communityId: 42,
  role: 'cam' as const,
  isAdmin: true,
  isUnitOwner: false,
  displayTitle: 'Community Association Manager',
  communityType: 'condo_718' as const,
};

type NextRequestInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function postReq(
  id: string | number,
  opts: {
    body?: unknown;
    query?: string;
    headers?: Record<string, string>;
  } = {},
): NextRequest {
  const url =
    `http://localhost:3000/api/v1/esign/submissions/${id}/finalize` +
    (opts.query ? `?${opts.query}` : '');
  const init: NextRequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
  };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
  }
  return new NextRequest(url, init);
}

function routeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('POST /api/v1/esign/submissions/[id]/finalize', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserIdMock.mockResolvedValue('user-admin-1');
    resolveEffectiveCommunityIdMock.mockReturnValue(42);
    assertNotDemoGraceMock.mockResolvedValue(undefined);
    requireCommunityMembershipMock.mockResolvedValue(ADMIN_MEMBERSHIP);
    requireEsignWritePermissionMock.mockResolvedValue(undefined);
    requirePlanFeatureMock.mockResolvedValue(undefined);
    finalizeSubmissionMock.mockResolvedValue({ status: 'completed' });
  });

  it('finalizes a submission using communityId from the body and returns its status', async () => {
    const res = await POST(
      postReq(12, { body: { communityId: 42 }, headers: { 'x-request-id': 'req-abc' } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { status: string } };
    expect(json.data).toEqual({ status: 'completed' });
    expect(resolveEffectiveCommunityIdMock).toHaveBeenCalledWith(expect.anything(), 42);
    expect(assertNotDemoGraceMock).toHaveBeenCalledWith(42);
    expect(requireCommunityMembershipMock).toHaveBeenCalledWith(42, 'user-admin-1');
    expect(requireEsignWritePermissionMock).toHaveBeenCalledWith(ADMIN_MEMBERSHIP);
    expect(requirePlanFeatureMock).toHaveBeenCalledWith(42, 'hasEsign');
    expect(finalizeSubmissionMock).toHaveBeenCalledWith(42, 12, { userId: 'user-admin-1', requestId: 'req-abc' });
  });

  it('takes the community from the middleware header when the body omits it', async () => {
    const res = await POST(postReq(12, { body: {} }), routeCtx('12'));

    expect(res.status).toBe(200);
    expect(resolveEffectiveCommunityIdMock).toHaveBeenCalledWith(expect.anything(), undefined);
    expect(finalizeSubmissionMock).toHaveBeenCalledWith(42, 12, { userId: 'user-admin-1', requestId: null });
  });

  it('forwards a null x-request-id when the header is absent', async () => {
    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(200);
    const call = finalizeSubmissionMock.mock.calls[0]!;
    expect(call[2]).toEqual({ userId: 'user-admin-1', requestId: null });
  });

  it('returns 401 when unauthenticated; downstream gates not called', async () => {
    requireAuthenticatedUserIdMock.mockRejectedValueOnce(new UnauthorizedError());

    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(401);
    expect(assertNotDemoGraceMock).not.toHaveBeenCalled();
    expect(requireCommunityMembershipMock).not.toHaveBeenCalled();
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 400 VALIDATION_ERROR when params.id is zero', async () => {
    const res = await POST(
      postReq('0', { body: { communityId: 42 } }),
      routeCtx('0'),
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('VALIDATION_ERROR');
    expect(requireAuthenticatedUserIdMock).not.toHaveBeenCalled();
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 400 VALIDATION_ERROR when params.id is non-numeric', async () => {
    const res = await POST(
      postReq('abc', { body: { communityId: 42 } }),
      routeCtx('abc'),
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('VALIDATION_ERROR');
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 403 during the demo grace window; downstream gates not called', async () => {
    assertNotDemoGraceMock.mockRejectedValueOnce(new ForbiddenError('Demo expired'));

    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(403);
    expect(requireCommunityMembershipMock).not.toHaveBeenCalled();
    expect(requireEsignWritePermissionMock).not.toHaveBeenCalled();
    expect(requirePlanFeatureMock).not.toHaveBeenCalled();
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 403 when the caller is not a member of the resolved community', async () => {
    requireCommunityMembershipMock.mockRejectedValueOnce(
      new ForbiddenError('Not a member of this community'),
    );

    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(403);
    expect(requireEsignWritePermissionMock).not.toHaveBeenCalled();
    expect(requirePlanFeatureMock).not.toHaveBeenCalled();
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 403 when esign write permission is denied; plan gate not called', async () => {
    requireEsignWritePermissionMock.mockRejectedValueOnce(
      new ForbiddenError('E-Sign write permission required'),
    );

    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(403);
    expect(requirePlanFeatureMock).not.toHaveBeenCalled();
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });

  it('returns 403 when the plan feature gate denies hasEsign', async () => {
    requirePlanFeatureMock.mockRejectedValueOnce(
      new ForbiddenError('E-Sign not included in current plan'),
    );

    const res = await POST(
      postReq(12, { body: { communityId: 42 } }),
      routeCtx('12'),
    );

    expect(res.status).toBe(403);
    expect(finalizeSubmissionMock).not.toHaveBeenCalled();
  });
});
