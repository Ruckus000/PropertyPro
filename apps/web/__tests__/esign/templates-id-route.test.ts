/**
 * Unit tests — `GET` / `PATCH` / `DELETE /api/v1/esign/templates/[id]` (A1 drain #132).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ForbiddenError } from '../../src/lib/api/errors/ForbiddenError';
import { UnauthorizedError } from '../../src/lib/api/errors/UnauthorizedError';

const {
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  parseCommunityIdFromQueryMock,
  parseCommunityIdFromBodyMock,
  requireEsignManagementReadMock,
  requireEsignWritePermissionMock,
  assertNotDemoGraceMock,
  requirePlanFeatureMock,
  getTemplateMock,
  updateTemplateMock,
  archiveTemplateMock,
} = vi.hoisted(() => ({
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  parseCommunityIdFromQueryMock: vi.fn(),
  parseCommunityIdFromBodyMock: vi.fn(),
  requireEsignManagementReadMock: vi.fn(),
  requireEsignWritePermissionMock: vi.fn(),
  assertNotDemoGraceMock: vi.fn(),
  requirePlanFeatureMock: vi.fn(),
  getTemplateMock: vi.fn(),
  updateTemplateMock: vi.fn(),
  archiveTemplateMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));

vi.mock('@/lib/finance/request', () => ({
  parseCommunityIdFromQuery: parseCommunityIdFromQueryMock,
  parseCommunityIdFromBody: parseCommunityIdFromBodyMock,
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignManagementRead: requireEsignManagementReadMock,
  requireEsignWritePermission: requireEsignWritePermissionMock,
}));

vi.mock('@/lib/middleware/demo-grace-guard', () => ({
  assertNotDemoGrace: assertNotDemoGraceMock,
}));

vi.mock('@/lib/services/storage-validators', () => ({
  assertCommunityOwnedStoragePath: vi.fn(),
}));

// The PDF file checks have their own suite (esign-send-checks.test.ts); the route
// tests stay on auth and wiring, so the file read is stubbed.
vi.mock('@/lib/services/esign/send-checks', () => ({
  inspectStoredPdf: vi.fn().mockResolvedValue({ pageCount: 10 }),
  assertFieldsOnPages: vi.fn(),
}));

vi.mock('@/lib/middleware/plan-guard', () => ({
  requirePlanFeature: requirePlanFeatureMock,
}));

vi.mock('@/lib/services/esign-service', () => ({
  getTemplate: getTemplateMock,
  updateTemplate: updateTemplateMock,
  archiveTemplate: archiveTemplateMock,
}));

import { DELETE, GET, PATCH } from '../../src/app/api/v1/esign/templates/[id]/route';

const MEMBERSHIP = {
  userId: 'user-staff',
  communityId: 42,
  role: 'cam' as const,
  isAdmin: true,
  isUnitOwner: false,
  displayTitle: 'CAM',
  communityType: 'condo_718' as const,
};

const TEMPLATE = {
  id: 7,
  name: 'Lease',
  status: 'active',
  sourceDocumentPath: 'communities/42/esign-templates/lease.pdf',
  fieldsSchema: { version: 1, signerRoles: ['owner'], fields: [] },
};

function routeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('/api/v1/esign/templates/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserIdMock.mockResolvedValue('user-staff');
    requireCommunityMembershipMock.mockResolvedValue(MEMBERSHIP);
    parseCommunityIdFromQueryMock.mockReturnValue(42);
    parseCommunityIdFromBodyMock.mockReturnValue(42);
    requireEsignManagementReadMock.mockResolvedValue(undefined);
    requireEsignWritePermissionMock.mockResolvedValue(undefined);
    assertNotDemoGraceMock.mockResolvedValue(undefined);
    requirePlanFeatureMock.mockResolvedValue(undefined);
    getTemplateMock.mockResolvedValue(TEMPLATE);
    updateTemplateMock.mockResolvedValue(TEMPLATE);
    archiveTemplateMock.mockResolvedValue(undefined);
  });

  describe('GET', () => {
    it('returns template wrapped in { data }', async () => {
      const res = await GET(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7?communityId=42'),
        routeCtx('7'),
      );

      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: typeof TEMPLATE };
      expect(json.data).toEqual(TEMPLATE);
      expect(getTemplateMock).toHaveBeenCalledWith(42, 7);
      expect(requireEsignManagementReadMock).toHaveBeenCalledWith(MEMBERSHIP);
    });

    it('returns 400 for invalid id', async () => {
      const res = await GET(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/abc?communityId=42'),
        routeCtx('abc'),
      );

      expect(res.status).toBe(400);
      expect(getTemplateMock).not.toHaveBeenCalled();
    });

    it('returns 401 when unauthenticated', async () => {
      requireAuthenticatedUserIdMock.mockRejectedValueOnce(new UnauthorizedError());

      const res = await GET(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7?communityId=42'),
        routeCtx('7'),
      );

      expect(res.status).toBe(401);
    });
  });

  describe('PATCH', () => {
    it('updates template with x-request-id forwarded', async () => {
      const res = await PATCH(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7', {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            'x-request-id': 'req-xyz',
          },
          body: JSON.stringify({ communityId: 42, name: 'Updated' }),
        }),
        routeCtx('7'),
      );

      expect(res.status).toBe(200);
      expect(updateTemplateMock).toHaveBeenCalledWith(
        42,
        'user-staff',
        7,
        { name: 'Updated', description: undefined, fieldsSchema: undefined },
        'req-xyz',
      );
    });

    const patch = (body: Record<string, unknown>) =>
      PATCH(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId: 42, ...body }),
        }),
        routeCtx('7'),
      );

    it('restores an archived template with status active and nothing else', async () => {
      const res = await patch({ status: 'active' });

      expect(res.status).toBe(200);
      expect(updateTemplateMock).toHaveBeenCalledWith(
        42,
        'user-staff',
        7,
        expect.objectContaining({ status: 'active', name: undefined }),
        null,
      );
    });

    it('passes a cleared description through as null rather than dropping it', async () => {
      await patch({ description: null });
      expect(updateTemplateMock.mock.calls[0]![3]).toMatchObject({ description: null });
    });

    it('checks a replaced file and the layout against it before saving', async () => {
      const { inspectStoredPdf, assertFieldsOnPages } = await import(
        '@/lib/services/esign/send-checks'
      );
      vi.mocked(inspectStoredPdf).mockResolvedValueOnce({ pageCount: 3 });

      await patch({
        sourceDocumentPath: 'communities/42/esign-templates/new.pdf',
        templateType: 'proxy',
      });

      expect(inspectStoredPdf).toHaveBeenCalledWith(
        'documents',
        'communities/42/esign-templates/new.pdf',
        { deleteIfNotPdf: true },
      );
      // No new layout was sent, so the saved one is what must still fit.
      expect(assertFieldsOnPages).toHaveBeenCalledWith(TEMPLATE.fieldsSchema, 3);
      expect(updateTemplateMock.mock.calls[0]![3]).toMatchObject({
        sourceDocumentPath: 'communities/42/esign-templates/new.pdf',
        templateType: 'proxy',
      });
    });

    it('returns 403 when esign write denied', async () => {
      requireEsignWritePermissionMock.mockRejectedValueOnce(new ForbiddenError());

      const res = await PATCH(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId: 42, name: 'X' }),
        }),
        routeCtx('7'),
      );

      expect(res.status).toBe(403);
      expect(updateTemplateMock).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    it('archives template and returns { data: { success: true } }', async () => {
      const res = await DELETE(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7?communityId=42', {
          headers: { 'x-request-id': 'req-del' },
        }),
        routeCtx('7'),
      );

      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: { success: boolean } };
      expect(json.data.success).toBe(true);
      expect(archiveTemplateMock).toHaveBeenCalledWith(42, 'user-staff', 7, 'req-del');
    });

    it('forwards null x-request-id when header absent', async () => {
      await DELETE(
        new NextRequest('http://localhost:3000/api/v1/esign/templates/7?communityId=42'),
        routeCtx('7'),
      );

      expect(archiveTemplateMock).toHaveBeenCalledWith(42, 'user-staff', 7, null);
    });
  });
});
