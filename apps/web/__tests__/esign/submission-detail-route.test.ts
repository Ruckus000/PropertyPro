/**
 * Route unit tests — `GET /api/v1/esign/submissions/[id]`.
 *
 * GET: the detail (signers, history with names, PDFs, canManage). PATCH: the
 * code requirement and the expiry. Added alongside Plan A1 drain #118.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ForbiddenError } from '../../src/lib/api/errors/ForbiddenError';
import { UnauthorizedError } from '../../src/lib/api/errors/UnauthorizedError';

const {
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  parseCommunityIdFromQueryMock,
  requireEsignRecordReadMock,
  getSubmissionDetailMock,
  canSendEsignMock,
  requireEsignSendMock,
  resolveEffectiveCommunityIdMock,
  assertNotDemoGraceMock,
  setCodeRequiredMock,
  changeExpiryMock,
  createPresignedDownloadUrlMock,
} = vi.hoisted(() => ({
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  parseCommunityIdFromQueryMock: vi.fn(),
  requireEsignRecordReadMock: vi.fn(),
  getSubmissionDetailMock: vi.fn(),
  canSendEsignMock: vi.fn(),
  requireEsignSendMock: vi.fn(),
  resolveEffectiveCommunityIdMock: vi.fn(),
  assertNotDemoGraceMock: vi.fn(),
  setCodeRequiredMock: vi.fn(),
  changeExpiryMock: vi.fn(),
  createPresignedDownloadUrlMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));

vi.mock('@/lib/finance/request', () => ({
  parseCommunityIdFromQuery: parseCommunityIdFromQueryMock,
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignRecordRead: requireEsignRecordReadMock,
  requireEsignSend: requireEsignSendMock,
  canSendEsign: canSendEsignMock,
}));

vi.mock('@/lib/api/tenant-context', () => ({
  resolveEffectiveCommunityId: resolveEffectiveCommunityIdMock,
}));

vi.mock('@/lib/middleware/demo-grace-guard', () => ({
  assertNotDemoGrace: assertNotDemoGraceMock,
}));

vi.mock('@/lib/services/esign-service', () => ({
  getSubmissionDetail: getSubmissionDetailMock,
  setCodeRequired: setCodeRequiredMock,
  changeExpiry: changeExpiryMock,
}));

vi.mock('@propertypro/db', () => ({
  createPresignedDownloadUrl: createPresignedDownloadUrlMock,
}));

import { GET, PATCH } from '../../src/app/api/v1/esign/submissions/[id]/route';

const MEMBERSHIP = {
  userId: 'user-admin-1',
  communityId: 42,
  role: 'cam' as const,
  isAdmin: true,
  isUnitOwner: false,
  displayTitle: 'Community Association Manager',
  communityType: 'condo_718' as const,
};

const SUBMISSION_DETAIL = {
  submission: {
    id: 9,
    communityId: 42,
    templateId: 3,
    signedDocumentPath: 'esign/signed/doc-9.pdf',
    status: 'completed',
  },
  signers: [],
  events: [],
  sourceDocumentPath: 'esign/sent/doc-9-source.pdf',
};

function routeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/v1/esign/submissions/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserIdMock.mockResolvedValue('user-admin-1');
    parseCommunityIdFromQueryMock.mockReturnValue(42);
    requireCommunityMembershipMock.mockResolvedValue(MEMBERSHIP);
    requireEsignRecordReadMock.mockResolvedValue(undefined);
    getSubmissionDetailMock.mockResolvedValue(SUBMISSION_DETAIL);
    canSendEsignMock.mockResolvedValue(true);
    requireEsignSendMock.mockResolvedValue(undefined);
    resolveEffectiveCommunityIdMock.mockReturnValue(42);
    assertNotDemoGraceMock.mockResolvedValue(undefined);
    setCodeRequiredMock.mockResolvedValue(undefined);
    changeExpiryMock.mockResolvedValue(undefined);
    createPresignedDownloadUrlMock.mockImplementation(async (_bucket: string, path: string) => {
      return `https://signed.example/${path}`;
    });
  });

  it('returns submission detail with presigned URLs wrapped in { data }', async () => {
    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/9?communityId=42',
    );
    const res = await GET(req, routeCtx('9'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({
      submission: SUBMISSION_DETAIL.submission,
      signers: [],
      events: [],
      previewPdfUrl: 'https://signed.example/esign/signed/doc-9.pdf',
      sourcePdfUrl: 'https://signed.example/esign/sent/doc-9-source.pdf',
      downloadUrl: 'https://signed.example/esign/signed/doc-9.pdf',
      canManage: true,
    });
    expect(json.data).not.toHaveProperty('sourceDocumentPath');
    expect(getSubmissionDetailMock).toHaveBeenCalledWith(42, 9);
  });

  it('returns 401 for unauthenticated requests', async () => {
    requireAuthenticatedUserIdMock.mockRejectedValueOnce(new UnauthorizedError());
    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/9?communityId=42',
    );

    const res = await GET(req, routeCtx('9'));
    expect(res.status).toBe(401);
    expect(getSubmissionDetailMock).not.toHaveBeenCalled();
  });

  it('returns 400 for invalid params.id before service call', async () => {
    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/0?communityId=42',
    );

    const res = await GET(req, routeCtx('0'));
    expect(res.status).toBe(400);
    expect(getSubmissionDetailMock).not.toHaveBeenCalled();
  });

  it('returns 403 when esign read permission is denied', async () => {
    requireEsignRecordReadMock.mockRejectedValueOnce(
      new ForbiddenError('E-Sign read permission required'),
    );
    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/9?communityId=42',
    );

    const res = await GET(req, routeCtx('9'));
    expect(res.status).toBe(403);
    expect(getSubmissionDetailMock).not.toHaveBeenCalled();
  });

  it('falls back to the source PDF for the preview when there is no signed document', async () => {
    getSubmissionDetailMock.mockResolvedValueOnce({
      ...SUBMISSION_DETAIL,
      submission: { ...SUBMISSION_DETAIL.submission, signedDocumentPath: null },
    });

    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/9?communityId=42',
    );
    const res = await GET(req, routeCtx('9'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.previewPdfUrl).toBe('https://signed.example/esign/sent/doc-9-source.pdf');
    expect(json.data.downloadUrl).toBeNull();
  });

  it('says canManage is false when the plan or subscription no longer allows sending', async () => {
    canSendEsignMock.mockResolvedValueOnce(false);
    const req = new NextRequest(
      'http://localhost:3000/api/v1/esign/submissions/9?communityId=42',
    );
    const json = await (await GET(req, routeCtx('9'))).json();
    expect(json.data.canManage).toBe(false);
    expect(json.data.signers).toEqual([]);
  });
});

describe('PATCH /api/v1/esign/submissions/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserIdMock.mockResolvedValue('user-admin-1');
    requireCommunityMembershipMock.mockResolvedValue(MEMBERSHIP);
    requireEsignSendMock.mockResolvedValue(undefined);
    resolveEffectiveCommunityIdMock.mockReturnValue(42);
    assertNotDemoGraceMock.mockResolvedValue(undefined);
    setCodeRequiredMock.mockResolvedValue(undefined);
    changeExpiryMock.mockResolvedValue(undefined);
  });

  function patch(body: unknown, headers: Record<string, string> = {}) {
    return new NextRequest('http://localhost:3000/api/v1/esign/submissions/9', {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers },
    });
  }

  it('turns the code on, or moves the expiry, through the send gate', async () => {
    const res = await PATCH(
      patch({ communityId: 42, requireCode: true }, { 'x-request-id': 'r1' }),
      routeCtx('9'),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ success: true });
    expect(requireEsignSendMock).toHaveBeenCalledWith(42, MEMBERSHIP);
    expect(setCodeRequiredMock).toHaveBeenCalledWith(42, 'user-admin-1', 9, true, 'r1');
    await PATCH(patch({ communityId: 42, expiresAt: '2030-01-05T00:00:00.000Z' }, { 'x-request-id': 'r1' }), routeCtx('9'));
    expect(changeExpiryMock).toHaveBeenCalledWith(42, 'user-admin-1', 9, new Date('2030-01-05T00:00:00.000Z'), 'r1');
  });

  it('refuses both at once, so a refusal of the second cannot leave the first done', async () => {
    const res = await PATCH(
      patch({ communityId: 42, requireCode: true, expiresAt: '2030-01-05T00:00:00.000Z' }),
      routeCtx('9'),
    );
    expect(res.status).toBe(400);
    expect(setCodeRequiredMock).not.toHaveBeenCalled();
    expect(changeExpiryMock).not.toHaveBeenCalled();
  });

  it('clears the expiry with null and leaves the code alone', async () => {
    await PATCH(patch({ communityId: 42, expiresAt: null }), routeCtx('9'));
    expect(changeExpiryMock).toHaveBeenCalledWith(42, 'user-admin-1', 9, null, null);
    expect(setCodeRequiredMock).not.toHaveBeenCalled();
  });

  it('refuses an empty change before any gate or service', async () => {
    const res = await PATCH(patch({ communityId: 42 }), routeCtx('9'));
    expect(res.status).toBe(400);
    expect(setCodeRequiredMock).not.toHaveBeenCalled();
    expect(changeExpiryMock).not.toHaveBeenCalled();
  });

  it('is refused during a support session, before anything else', async () => {
    const res = await PATCH(
      patch({ communityId: 42, requireCode: true }, { 'x-support-session-id': 'sess-1', 'x-support-community-id': '42' }),
      routeCtx('9'),
    );
    expect(res.status).toBe(403);
    expect(requireEsignSendMock).not.toHaveBeenCalled();
    expect(setCodeRequiredMock).not.toHaveBeenCalled();
  });

  it('is refused when the plan or subscription gate says no', async () => {
    requireEsignSendMock.mockRejectedValueOnce(new ForbiddenError('Your subscription is no longer active.'));
    const res = await PATCH(patch({ communityId: 42, requireCode: true }), routeCtx('9'));
    expect(res.status).toBe(403);
    expect(setCodeRequiredMock).not.toHaveBeenCalled();
  });
});
