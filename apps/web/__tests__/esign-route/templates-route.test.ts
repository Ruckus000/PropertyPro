/**
 * Unit tests for `/api/v1/esign/templates` GET — locks in the
 * `safeParse + ValidationError` enum-validation contract from #232 (status
 * AND type filters) and the happy-path response shape.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  listTemplatesMock,
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  requireEsignManagementReadMock,
  parseCommunityIdFromQueryMock,
} = vi.hoisted(() => ({
  listTemplatesMock: vi.fn(),
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  requireEsignManagementReadMock: vi.fn(),
  parseCommunityIdFromQueryMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));

vi.mock('@/lib/finance/request', () => ({
  parseCommunityIdFromQuery: parseCommunityIdFromQueryMock,
  parseCommunityIdFromBody: vi.fn(),
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignManagementRead: requireEsignManagementReadMock,
  requireEsignWritePermission: vi.fn(),
}));

vi.mock('@/lib/services/esign-service', () => ({
  createTemplate: vi.fn(),
  listTemplates: listTemplatesMock,
}));

// Stub the upload validators (own unit suite in storage-validators.test.ts)
// so importing the route module doesn't pull the real @propertypro/db barrel.
vi.mock('@/lib/services/storage-validators', () => ({
  assertCommunityOwnedStoragePath: vi.fn(),
  assertPdfMagicBytes: vi.fn().mockResolvedValue(undefined),
}));

// The PDF file checks have their own suite (esign-send-checks.test.ts); the route
// tests stay on auth and wiring, so the file read is stubbed.
vi.mock('@/lib/services/esign/send-checks', () => ({
  inspectStoredPdf: vi.fn().mockResolvedValue({ pageCount: 10 }),
  assertFieldsOnPages: vi.fn(),
}));

vi.mock('@/lib/middleware/plan-guard', () => ({
  requirePlanFeature: vi.fn().mockResolvedValue(undefined),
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

vi.mock('@/lib/api/zod/error-formatter', () => ({
  formatZodErrors: vi.fn(() => []),
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: vi.fn(() => ({})),
}));

import { GET } from '../../src/app/api/v1/esign/templates/route';

function makeRequest(url: string) {
  return new NextRequest(new URL(url, 'http://localhost:3000'));
}

/**
 * Shape the tests below assert on the thrown ValidationError. Named rather than
 * inlined so `err as CaughtValidationError` keeps its type: inside the `catch`,
 * `typeof caught` is control-flow-narrowed to `null` (the only assignment so
 * far), which made the cast erase the shape.
 */
type CaughtValidationError = Error & {
  details?: { fields?: Array<{ field: string; message: string }> };
};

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
  parseCommunityIdFromQueryMock.mockReturnValue(COMMUNITY_ID);
  requireCommunityMembershipMock.mockResolvedValue(membership);
  requireEsignManagementReadMock.mockResolvedValue(undefined);
});

describe('GET /api/v1/esign/templates', () => {
  it('returns the listTemplates result wrapped in { data }', async () => {
    const rows = [{ id: 1, status: 'active', type: 'proxy' }];
    listTemplatesMock.mockResolvedValueOnce(rows);

    const response = await GET(makeRequest(`/api/v1/esign/templates?communityId=${COMMUNITY_ID}`));
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({ data: rows });
    expect(listTemplatesMock).toHaveBeenCalledWith(COMMUNITY_ID, {
      status: undefined,
      type: undefined,
    });
    // The gate this route runs is the management one, not `esign:read`, which
    // residents also hold. `esign-route-helpers.test.ts` proves what that gate
    // refuses; this proves the route actually reaches it.
    expect(requireEsignManagementReadMock).toHaveBeenCalledWith(membership);
  });

  it('passes valid status + type filters through to listTemplates', async () => {
    listTemplatesMock.mockResolvedValueOnce([]);

    await GET(
      makeRequest(
        `/api/v1/esign/templates?communityId=${COMMUNITY_ID}&status=active&type=proxy`,
      ),
    );

    expect(listTemplatesMock).toHaveBeenCalledWith(COMMUNITY_ID, {
      status: 'active',
      type: 'proxy',
    });
  });

  it('rejects an invalid status with ValidationError (400, not 500) — #232 contract', async () => {
    await expect(
      GET(makeRequest(`/api/v1/esign/templates?communityId=${COMMUNITY_ID}&status=nope`)),
    ).rejects.toThrow('Invalid status filter');
    expect(listTemplatesMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid type with ValidationError (400, not 500) — #232 contract', async () => {
    await expect(
      GET(makeRequest(`/api/v1/esign/templates?communityId=${COMMUNITY_ID}&type=garbage`)),
    ).rejects.toThrow('Invalid type filter');
    expect(listTemplatesMock).not.toHaveBeenCalled();
  });

  it('lists accepted status values in the ValidationError details', async () => {
    let caught: CaughtValidationError | null = null;
    try {
      await GET(makeRequest(`/api/v1/esign/templates?communityId=${COMMUNITY_ID}&status=nope`));
    } catch (err) {
      caught = err as CaughtValidationError;
    }
    expect(caught?.details?.fields?.[0]?.field).toBe('status');
    const msg = caught?.details?.fields?.[0]?.message ?? '';
    expect(msg).toMatch(/active/);
    expect(msg).toMatch(/archived/);
  });

  it('lists accepted type values in the ValidationError details', async () => {
    let caught: CaughtValidationError | null = null;
    try {
      await GET(makeRequest(`/api/v1/esign/templates?communityId=${COMMUNITY_ID}&type=garbage`));
    } catch (err) {
      caught = err as CaughtValidationError;
    }
    expect(caught?.details?.fields?.[0]?.field).toBe('type');
    const msg = caught?.details?.fields?.[0]?.message ?? '';
    for (const t of ['proxy', 'consent', 'lease_addendum', 'maintenance_auth', 'custom']) {
      expect(msg).toMatch(new RegExp(t));
    }
  });

  it('validates status before type — only one error surfaces if both are invalid', async () => {
    await expect(
      GET(
        makeRequest(
          `/api/v1/esign/templates?communityId=${COMMUNITY_ID}&status=nope&type=garbage`,
        ),
      ),
    ).rejects.toThrow('Invalid status filter');
    expect(listTemplatesMock).not.toHaveBeenCalled();
  });
});
