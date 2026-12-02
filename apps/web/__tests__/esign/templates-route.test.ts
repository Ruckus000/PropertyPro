/**
 * Unit tests for `/api/v1/esign/templates` GET + POST (A1 drain #124).
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  listTemplatesMock,
  createTemplateMock,
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  requireEsignManagementReadMock,
  requireEsignSendMock,
  resolveEffectiveCommunityIdMock,
  parseCommunityIdFromBodyMock,
} = vi.hoisted(() => ({
  listTemplatesMock: vi.fn(),
  createTemplateMock: vi.fn(),
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  requireEsignManagementReadMock: vi.fn(),
  requireEsignSendMock: vi.fn(),
  resolveEffectiveCommunityIdMock: vi.fn(),
  parseCommunityIdFromBodyMock: vi.fn(),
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

vi.mock('@/lib/finance/request', () => ({
  parseCommunityIdFromQuery: vi.fn(),
  parseCommunityIdFromBody: parseCommunityIdFromBodyMock,
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignManagementRead: requireEsignManagementReadMock,
  requireEsignSend: requireEsignSendMock,
}));

vi.mock('@/lib/services/esign-service', () => ({
  createTemplate: createTemplateMock,
  listTemplates: listTemplatesMock,
}));

// The path-ownership validator has its own unit suite
// (storage-validators.test.ts); here we stub it so the POST route test
// stays focused on auth/envelope wiring and doesn't need real storage / db.
vi.mock('@/lib/services/storage-validators', () => ({
  assertCommunityOwnedStoragePath: vi.fn(),
}));

// The PDF file checks have their own suite (esign-send-checks.test.ts); the route
// tests stay on auth and wiring, so the file read is stubbed.
vi.mock('@/lib/services/esign/send-checks', () => ({
  inspectStoredPdf: vi.fn().mockResolvedValue({ pageCount: 10 }),
  assertFieldsOnPages: vi.fn(),
}));


vi.mock('@/lib/middleware/demo-grace-guard', () => ({
  assertNotDemoGrace: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/api/error-handler', () => ({
  withErrorHandler: (handler: unknown) => handler,
}));

vi.mock('@/lib/api/errors', () => ({
  ValidationError: class ValidationError extends Error {
    details?: Record<string, unknown>;
    constructor(msg: string, details?: Record<string, unknown>) {
      super(msg);
      this.name = 'ValidationError';
      this.details = details;
    }
  },
}));

import { GET, POST } from '../../src/app/api/v1/esign/templates/route';
import { assertCommunityOwnedStoragePath } from '@/lib/services/storage-validators';
import { inspectStoredPdf } from '@/lib/services/esign/send-checks';

const COMMUNITY_ID = 99;

const membership = {
  userId: 'user-staff',
  communityId: COMMUNITY_ID,
  role: 'cam',
  isAdmin: true,
  isUnitOwner: false,
  communityType: 'condo_718',
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAuthenticatedUserIdMock.mockResolvedValue('user-staff');
  resolveEffectiveCommunityIdMock.mockReturnValue(COMMUNITY_ID);
  parseCommunityIdFromBodyMock.mockReturnValue(COMMUNITY_ID);
  requireCommunityMembershipMock.mockResolvedValue(membership);
  requireEsignManagementReadMock.mockResolvedValue(undefined);
  requireEsignSendMock.mockResolvedValue(undefined);
});

describe('GET /api/v1/esign/templates', () => {
  it('returns listTemplates result wrapped in { data }', async () => {
    const rows = [{ id: 1, status: 'active' }];
    listTemplatesMock.mockResolvedValueOnce(rows);

    const response = await GET(
      new NextRequest(`http://localhost:3000/api/v1/esign/templates?communityId=${COMMUNITY_ID}`),
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({ data: rows });
    expect(listTemplatesMock).toHaveBeenCalledWith(COMMUNITY_ID, { status: undefined, type: undefined });
    // The gate this route runs is the management one, not `esign:read`,
    // which residents also hold. `esign-route-helpers.test.ts` proves what
    // that gate refuses; this proves the route actually reaches it.
    expect(requireEsignManagementReadMock).toHaveBeenCalledWith(membership);
  });

  it('rejects an invalid status with ValidationError (400 path) — #232 contract', async () => {
    await expect(
      GET(
        new NextRequest(`http://localhost:3000/api/v1/esign/templates?communityId=${COMMUNITY_ID}&status=invalid`),
      ),
    ).rejects.toThrow('Invalid status filter');
    expect(listTemplatesMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid type with ValidationError (400 path) — #232 contract', async () => {
    await expect(
      GET(
        new NextRequest(`http://localhost:3000/api/v1/esign/templates?communityId=${COMMUNITY_ID}&type=invalid`),
      ),
    ).rejects.toThrow('Invalid type filter');
    expect(listTemplatesMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/esign/templates', () => {
  const validBody = {
    communityId: COMMUNITY_ID,
    name: 'Proxy Form',
    templateType: 'proxy',
    sourceDocumentPath: `communities/${COMMUNITY_ID}/esign-templates/template.pdf`,
    fieldsSchema: {
      version: 1 as const,
      fields: [],
      signerRoles: ['owner'],
    },
  };

  it('creates a template after validating the storage path and PDF bytes', async () => {
    const created = { id: 5, ...validBody };
    createTemplateMock.mockResolvedValueOnce(created);

    const response = await POST(
      new NextRequest('http://localhost:3000/api/v1/esign/templates', {
        method: 'POST',
        body: JSON.stringify(validBody),
      }),
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({ data: created });
    // Cross-tenant path validation and the PDF check must run before the write.
    expect(assertCommunityOwnedStoragePath).toHaveBeenCalledWith(
      `communities/${COMMUNITY_ID}/esign-templates/template.pdf`,
      COMMUNITY_ID,
      'esign-templates',
    );
    // One read confirms the upload is a PDF (deleting it if not) and finishable.
    expect(inspectStoredPdf).toHaveBeenCalledWith(
      'documents',
      `communities/${COMMUNITY_ID}/esign-templates/template.pdf`,
      { deleteIfNotPdf: true },
    );
    // Saving a template needs the plan and a subscription that allows changes, not just the permission.
    expect(requireEsignSendMock).toHaveBeenCalledWith(COMMUNITY_ID, membership);
    expect(createTemplateMock).toHaveBeenCalled();
  });

  it('refuses a file that cannot be signed, and a field past its last page, before saving', async () => {
    const { assertFieldsOnPages } = await import('@/lib/services/esign/send-checks');
    const post = () =>
      POST(
        new NextRequest('http://localhost:3000/api/v1/esign/templates', {
          method: 'POST',
          body: JSON.stringify(validBody),
        }),
      );

    vi.mocked(inspectStoredPdf).mockRejectedValueOnce(new Error('This PDF is password-protected'));
    await expect(post()).rejects.toThrow(/password-protected/);

    vi.mocked(inspectStoredPdf).mockResolvedValueOnce({ pageCount: 2 });
    createTemplateMock.mockResolvedValueOnce({ id: 1 });
    await post();
    expect(assertFieldsOnPages).toHaveBeenCalledWith(validBody.fieldsSchema, 2);

    createTemplateMock.mockClear();
    vi.mocked(assertFieldsOnPages).mockImplementationOnce(() => {
      throw new Error('A field is placed on page 3');
    });
    await expect(post()).rejects.toThrow(/page 3/);
    expect(createTemplateMock).not.toHaveBeenCalled();
  });
});
