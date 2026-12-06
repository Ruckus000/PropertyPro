/**
 * Unit tests for `/api/v1/esign/submissions` GET — locks in the
 * `safeParse + ValidationError` enum-validation contract from #232 and the
 * happy-path response shape.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  listSubmissionPageMock,
  createSubmissionMock,
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  requireEsignRecordReadMock,
  requireEsignSendMock,
  resolveEffectiveCommunityIdMock,
  parseCommunityIdFromBodyMock,
  assertNotDemoGraceMock,
  assertCommunityOwnedStoragePathMock,
  getTemplateMock,
  findReplayedSubmissionMock,
  toDetailSignersMock,
} = vi.hoisted(() => ({
  toDetailSignersMock: vi.fn(),
  findReplayedSubmissionMock: vi.fn(),
  assertCommunityOwnedStoragePathMock: vi.fn(),
  getTemplateMock: vi.fn(),
  listSubmissionPageMock: vi.fn(),
  createSubmissionMock: vi.fn(),
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  requireEsignRecordReadMock: vi.fn(),
  requireEsignSendMock: vi.fn(),
  resolveEffectiveCommunityIdMock: vi.fn(),
  parseCommunityIdFromBodyMock: vi.fn(),
  assertNotDemoGraceMock: vi.fn(),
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
  parseCommunityIdFromBody: parseCommunityIdFromBodyMock,
}));

vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignRecordRead: requireEsignRecordReadMock,
  requireEsignSend: requireEsignSendMock,
}));

vi.mock('@/lib/services/esign-service', () => ({
  getTemplate: getTemplateMock,
  createSubmission: createSubmissionMock,
  findReplayedSubmission: findReplayedSubmissionMock,
  listSubmissionPage: listSubmissionPageMock,
  toDetailSigners: toDetailSignersMock,
}));

// The PDF file checks have their own suite (esign-send-checks.test.ts); the route
// tests stay on auth and wiring, so the file read is stubbed.
vi.mock('@/lib/services/esign/send-checks', () => ({
  inspectStoredPdf: vi.fn().mockResolvedValue({ pageCount: 10 }),
  assertFieldsOnPages: vi.fn(),
}));

vi.mock('@/lib/middleware/demo-grace-guard', () => ({
  assertNotDemoGrace: assertNotDemoGraceMock,
}));


// The starter branch has its own suite (starter-send-route.test.ts).
vi.mock('@/lib/services/esign/starter-render', () => ({
  consumeStarterRenderBudget: vi.fn(),
  defaultStarterSubject: vi.fn(),
  renderStarterForCommunity: vi.fn(),
}));

vi.mock('@/lib/services/storage-validators', () => ({
  assertCommunityOwnedStoragePath: assertCommunityOwnedStoragePathMock,
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: vi.fn(() => ({})),
}));

import { assertFieldsOnPages, inspectStoredPdf } from '@/lib/services/esign/send-checks';
import { ValidationError } from '../../src/lib/api/errors';
import { GET, POST } from '../../src/app/api/v1/esign/submissions/route';

function makeRequest(url: string) {
  return new NextRequest(new URL(url, 'http://localhost:3000'));
}

const COMMUNITY_ID = 99;

const TEMPLATE = {
  id: 3,
  sourceDocumentPath: 'communities/1/esign-templates/t.pdf',
  fieldsSchema: { version: 1, signerRoles: [], fields: [] },
};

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
  requireEsignRecordReadMock.mockResolvedValue(undefined);
  requireEsignSendMock.mockResolvedValue(undefined);
  assertNotDemoGraceMock.mockResolvedValue(undefined);
  assertCommunityOwnedStoragePathMock.mockReturnValue(undefined);
  getTemplateMock.mockResolvedValue(TEMPLATE);
  findReplayedSubmissionMock.mockResolvedValue(null);
  // Stands in for the real projection (views.test.ts): keeps only the id.
  toDetailSignersMock.mockImplementation((rows: Array<{ id: number }>) => rows.map((row) => ({ id: row.id, projected: true })));
});

describe('GET /api/v1/esign/submissions', () => {
  const PAGE = { nextCursor: null, hasMore: false, pageSize: 50 };

  it('returns one page in the canonical envelope, and asks for it as the signed-in user', async () => {
    const rows = [{ id: 1, status: 'pending' }, { id: 2, status: 'completed' }];
    listSubmissionPageMock.mockResolvedValueOnce({ data: rows, pagination: PAGE });

    const response = await GET(makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}`));
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({ data: { data: rows, pagination: PAGE } });
    expect(listSubmissionPageMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      { status: undefined },
      { userId: 'user-staff', support: false },
    );
    // The gate is the record gate (type + manager permission), not `esign:read`,
    // which residents also hold. `esign-route-helpers.test.ts` proves what it refuses.
    expect(requireEsignRecordReadMock).toHaveBeenCalledWith(membership);
  });

  it('passes the cursor, page size and a valid status through; an empty cursor counts as none', async () => {
    listSubmissionPageMock.mockResolvedValue({ data: [], pagination: PAGE });

    await GET(
      makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}&status=pending&cursor=abc&pageSize=20`),
    );
    expect(listSubmissionPageMock).toHaveBeenLastCalledWith(
      COMMUNITY_ID,
      { status: 'pending', cursor: 'abc', pageSize: 20 },
      expect.anything(),
    );

    await GET(makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}&cursor=&pageSize=`));
    expect(listSubmissionPageMock).toHaveBeenLastCalledWith(COMMUNITY_ID, { status: undefined }, expect.anything());
  });

  it('refuses a page size that is not a positive whole number', async () => {
    const response = await GET(
      makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}&pageSize=-3`),
    );
    expect(response.status).toBe(400);
    expect(listSubmissionPageMock).not.toHaveBeenCalled();
  });

  it('tells the service when a support session is looking, so no signing link is shown', async () => {
    listSubmissionPageMock.mockResolvedValueOnce({ data: [], pagination: PAGE });
    await GET(
      new NextRequest(`http://localhost:3000/api/v1/esign/submissions?communityId=${COMMUNITY_ID}`, {
        headers: { 'x-support-session-id': 'sess-1', 'x-support-community-id': String(COMMUNITY_ID) },
      }),
    );
    expect(listSubmissionPageMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      { status: undefined },
      { userId: 'user-staff', support: true },
    );
  });

  it('rejects an invalid status with ValidationError (400, not 500) — #232 contract', async () => {
    const response = await GET(
      makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}&status=garbage`),
    );
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error.message).toBe('Invalid status filter');
    expect(listSubmissionPageMock).not.toHaveBeenCalled();
  });

  it('lists all accepted status values in the ValidationError details — #232 contract', async () => {
    const response = await GET(
      makeRequest(`/api/v1/esign/submissions?communityId=${COMMUNITY_ID}&status=garbage`),
    );
    const json = await response.json();
    const fieldMessage = json.error?.details?.fields?.[0]?.message ?? '';
    expect(json.error?.details?.fields?.[0]?.field).toBe('status');
    for (const s of ['pending', 'processing', 'completed', 'declined', 'expired']) {
      expect(fieldMessage).toMatch(new RegExp(s));
    }
  });
});

const CREATE_BODY = {
  communityId: COMMUNITY_ID,
  templateId: 3,
  signers: [{
    email: 'signer@example.com',
    name: 'Signer',
    role: 'owner',
    sortOrder: 0,
  }],
  signingOrder: 'parallel' as const,
  sendEmail: true,
};

const CREATE_RESULT = {
  submission: { id: 12, status: 'pending' },
  signers: [{ id: 1, email: 'signer@example.com' }],
};
const CREATE_ANSWER = { submission: CREATE_RESULT.submission, signers: [{ id: 1, projected: true }] };

/** What the service really returns: whole rows, with a link, a signature and the code hashes on them. */
const RAW_SIGNER = {
  id: 1,
  userId: null,
  name: 'Signer',
  email: 'signer@example.com',
  role: 'owner',
  status: 'pending',
  sortOrder: 0,
  completedAt: null,
  lastReminderAt: null,
  reminderCount: 0,
  slug: 'SECRET-SLUG',
  signedValues: { f1: { value: 'data:image/png;base64,SECRET-SIGNATURE' } },
  codeHash: 'SECRET-CODE-HASH',
  accessTokenHash: 'SECRET-ACCESS-HASH',
};

describe('POST /api/v1/esign/submissions', () => {
  beforeEach(() => {
    createSubmissionMock.mockResolvedValue(CREATE_RESULT);
  });

  it('creates submission and returns { data }', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
      method: 'POST',
      body: JSON.stringify(CREATE_BODY),
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
    });
    const response = await POST(req);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({ data: CREATE_ANSWER });
    expect(toDetailSignersMock).toHaveBeenCalledWith(CREATE_RESULT.signers, CREATE_RESULT.submission);
    expect(assertNotDemoGraceMock).toHaveBeenCalledWith(COMMUNITY_ID);
    expect(requireEsignSendMock).toHaveBeenCalledWith(COMMUNITY_ID, membership);
    expect(createSubmissionMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      'user-staff',
      expect.objectContaining({ templateId: 3, signingOrder: 'parallel' }),
      'req-1',
      { template: TEMPLATE },
    );
  });

  it('passes the request key to the service, and returns what the service answered with delivery and replay', async () => {
    const answer = { ...CREATE_RESULT, delivery: { requested: true, sent: 1, waiting: 0, failed: [] }, replayed: false };
    createSubmissionMock.mockResolvedValueOnce(answer);
    const key = '3f1c2a1e-6c1c-4f6e-9a55-0d7a1f2f9a10';
    const req = new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
      method: 'POST',
      body: JSON.stringify({ ...CREATE_BODY, requestKey: key }),
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-2' },
    });
    const response = await POST(req);

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ ...answer, signers: CREATE_ANSWER.signers });
    expect(createSubmissionMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      'user-staff',
      expect.objectContaining({ requestKey: key }),
      'req-2',
      { template: TEMPLATE },
    );
  });

  it('passes requireCode on to the service, and refuses one that is not true or false', async () => {
    const send = (requireCode: unknown) =>
      POST(
        new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
          method: 'POST',
          body: JSON.stringify({ ...CREATE_BODY, requireCode }),
          headers: { 'content-type': 'application/json' },
        }),
      );
    expect((await send(true)).status).toBe(200);
    expect(createSubmissionMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      'user-staff',
      expect.objectContaining({ requireCode: true }),
      null,
      { template: TEMPLATE },
    );
    createSubmissionMock.mockClear();
    expect((await send('yes')).status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  describe('a repeat of the same request key', () => {
    const KEY = '3f1c2a1e-6c1c-4f6e-9a55-0d7a1f2f9a10';
    const post = () =>
      POST(
        new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
          method: 'POST',
          body: JSON.stringify({ ...CREATE_BODY, requestKey: KEY }),
          headers: { 'content-type': 'application/json' },
        }),
      );

    it('hands back the request already made, before any template or PDF is read', async () => {
      findReplayedSubmissionMock.mockResolvedValueOnce(CREATE_RESULT);
      const response = await post();

      expect(response.status).toBe(200);
      expect((await response.json()).data).toEqual({ ...CREATE_ANSWER, delivery: null, replayed: true });
      expect(findReplayedSubmissionMock).toHaveBeenCalledWith(COMMUNITY_ID, 'user-staff', KEY);
      expect(createSubmissionMock).not.toHaveBeenCalled();
      expect(getTemplateMock).not.toHaveBeenCalled();
      expect(inspectStoredPdf).not.toHaveBeenCalled();
      expect(assertCommunityOwnedStoragePathMock).not.toHaveBeenCalled();
    });

    it('is asked only after the caller is allowed to send, so a key tells a stranger nothing', async () => {
      requireEsignSendMock.mockRejectedValueOnce(new ValidationError('plan'));
      await post();
      expect(findReplayedSubmissionMock).not.toHaveBeenCalled();
      expect(requireEsignSendMock).toHaveBeenCalledWith(COMMUNITY_ID, membership);
    });

    it('goes on to send when nothing was made under that key, and is not asked without a key', async () => {
      await post();
      expect(createSubmissionMock).toHaveBeenCalledTimes(1);
      createSubmissionMock.mockClear();
      findReplayedSubmissionMock.mockClear();
      await POST(
        new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
          method: 'POST',
          body: JSON.stringify(CREATE_BODY),
          headers: { 'content-type': 'application/json' },
        }),
      );
      expect(findReplayedSubmissionMock).not.toHaveBeenCalled();
      expect(createSubmissionMock).toHaveBeenCalledTimes(1);
    });
  });

  it('refuses a request key that is not a uuid, before any gate', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
      method: 'POST',
      body: JSON.stringify({ ...CREATE_BODY, requestKey: 'not-a-uuid' }),
      headers: { 'content-type': 'application/json' },
    });
    const response = await POST(req);
    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
    expect(assertNotDemoGraceMock).not.toHaveBeenCalled();
  });

  it('rejects invalid body via contract validation without calling gates', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
      method: 'POST',
      body: JSON.stringify({ communityId: COMMUNITY_ID }),
      headers: { 'content-type': 'application/json' },
    });
    const response = await POST(req);
    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
    expect(assertNotDemoGraceMock).not.toHaveBeenCalled();
  });
});



/**
 * A send that carries its own document instead of naming a template.
 *
 * The PDF arrives the same way a template's does — presigned upload straight
 * to storage — so the server sees only a caller-supplied path and a
 * client-asserted MIME type. Both trust gaps the template route closes have to
 * be closed here too, or this route becomes the way around them.
 */
const ONE_OFF_SCHEMA = {
  version: 1 as const,
  signerRoles: ['owner'],
  fields: [
    {
      id: 'f1',
      type: 'signature' as const,
      signerRole: 'owner',
      page: 0,
      x: 10,
      y: 20,
      width: 30,
      height: 5,
      required: true,
    },
  ],
};

const ONE_OFF_BODY = {
  communityId: COMMUNITY_ID,
  document: {
    name: 'Limited proxy.pdf',
    sourceDocumentPath: `communities/${COMMUNITY_ID}/esign-templates/one-off.pdf`,
    fieldsSchema: ONE_OFF_SCHEMA,
  },
  signers: [
    { email: 'signer@example.com', name: 'Signer', role: 'owner', sortOrder: 0 },
  ],
  signingOrder: 'parallel' as const,
  sendEmail: true,
};

function postJson(body: unknown) {
  return POST(
    new NextRequest('http://localhost:3000/api/v1/esign/submissions', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-9' },
    }),
  );
}

describe('POST /api/v1/esign/submissions — send with no template', () => {
  beforeEach(() => {
    createSubmissionMock.mockResolvedValue(CREATE_RESULT);
  });

  it('passes the document through to the service', async () => {
    const response = await postJson(ONE_OFF_BODY);

    expect(response.status).toBe(200);
    expect(createSubmissionMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      'user-staff',
      expect.objectContaining({
        templateId: undefined,
        document: ONE_OFF_BODY.document,
      }),
      'req-9',
      { template: null },
    );
  });

  it('rejects a storage path outside this community before creating anything', async () => {
    assertCommunityOwnedStoragePathMock.mockImplementationOnce(() => {
      throw new ValidationError('Storage path does not belong to this community.');
    });

    const response = await postJson(ONE_OFF_BODY);

    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
    expect(assertCommunityOwnedStoragePathMock).toHaveBeenCalledWith(
      ONE_OFF_BODY.document.sourceDocumentPath,
      COMMUNITY_ID,
      'esign-templates',
    );
  });

  it('rejects bytes that are not a PDF before creating anything, deleting the upload', async () => {
    vi.mocked(inspectStoredPdf).mockRejectedValueOnce(
      new ValidationError('Uploaded file is not a valid PDF.'),
    );

    const response = await postJson(ONE_OFF_BODY);

    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
    expect(inspectStoredPdf).toHaveBeenCalledWith(
      'documents',
      ONE_OFF_BODY.document.sourceDocumentPath,
      { deleteIfNotPdf: true },
    );
  });

  it('refuses a file that cannot be signed, before creating anything', async () => {
    vi.mocked(inspectStoredPdf).mockRejectedValueOnce(
      new ValidationError('This PDF is password-protected or restricted, so it cannot be signed.'),
    );

    const response = await postJson(ONE_OFF_BODY);

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain('password-protected');
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  it('checks every field against the number of pages the file has', async () => {
    vi.mocked(inspectStoredPdf).mockResolvedValueOnce({ pageCount: 4 });

    await postJson(ONE_OFF_BODY);

    expect(inspectStoredPdf).toHaveBeenCalledWith('documents', ONE_OFF_BODY.document.sourceDocumentPath, {
      deleteIfNotPdf: true,
    });
    expect(assertFieldsOnPages).toHaveBeenCalledWith(ONE_OFF_BODY.document.fieldsSchema, 4);
  });

  it('refuses a field past the last page, before creating anything', async () => {
    vi.mocked(assertFieldsOnPages).mockImplementationOnce(() => {
      throw new ValidationError('A field is placed on page 5, but this document has 1 page.');
    });

    const response = await postJson(ONE_OFF_BODY);

    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  it('leaves the upload gates alone when the request names a template', async () => {
    await postJson(CREATE_BODY);

    expect(assertCommunityOwnedStoragePathMock).not.toHaveBeenCalled();
    // The stored file is checked, but never deleted: it belongs to the template.
    expect(inspectStoredPdf).toHaveBeenCalledWith('documents', TEMPLATE.sourceDocumentPath, {
      deleteIfNotPdf: false,
    });
  });

  it('reads the template once and hands that same row to the service', async () => {
    await postJson(CREATE_BODY);

    expect(getTemplateMock).toHaveBeenCalledTimes(1);
    expect(createSubmissionMock.mock.calls[0]![4]).toEqual({ template: TEMPLATE });
  });

  it('refuses a request that names both a template and a document', async () => {
    const response = await postJson({ ...ONE_OFF_BODY, templateId: 3 });

    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  it('refuses a request that names neither', async () => {
    const { document: _omitted, ...withoutDocument } = ONE_OFF_BODY;
    const response = await postJson(withoutDocument);

    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });
});
