/**
 * Sending a starter form: `POST /api/v1/esign/submissions` with `starter`, and
 * `POST /api/v1/esign/starters/[key]/preview`.
 *
 * The form is drawn by the real renderer; the community row, the storage
 * upload and the request write are stubbed. What is pinned: the terms agreement,
 * the server drawing the PDF from the community's own row, the one-resident
 * rule, limits refused before anything is stored, a file taken back when the
 * send fails, and the record of which form and which words went out.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  createSubmissionMock,
  findReplayedSubmissionMock,
  toDetailSignersMock,
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  requireEsignSendMock,
  assertNotDemoGraceMock,
  uploadStarterDocumentMock,
  deleteStarterDocumentMock,
  consumeKeyedRateLimitMock,
  communityRowMock,
  requestRowsMock,
} = vi.hoisted(() => ({
  createSubmissionMock: vi.fn(),
  findReplayedSubmissionMock: vi.fn(),
  toDetailSignersMock: vi.fn(),
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  requireEsignSendMock: vi.fn(),
  assertNotDemoGraceMock: vi.fn(),
  uploadStarterDocumentMock: vi.fn(),
  deleteStarterDocumentMock: vi.fn(),
  consumeKeyedRateLimitMock: vi.fn(),
  communityRowMock: vi.fn(),
  requestRowsMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({ requireAuthenticatedUserId: requireAuthenticatedUserIdMock }));
vi.mock('@/lib/api/community-membership', () => ({ requireCommunityMembership: requireCommunityMembershipMock }));
vi.mock('@/lib/finance/request', () => ({ parseCommunityIdFromBody: (_req: unknown, id: number) => id }));
vi.mock('@/lib/api/tenant-context', () => ({ resolveEffectiveCommunityId: (_req: unknown, id: number) => id }));
vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignSend: requireEsignSendMock,
  requireEsignRecordRead: vi.fn(),
}));
vi.mock('@/lib/middleware/demo-grace-guard', () => ({ assertNotDemoGrace: assertNotDemoGraceMock }));
vi.mock('@/lib/services/esign-service', () => ({
  createSubmission: createSubmissionMock,
  findReplayedSubmission: findReplayedSubmissionMock,
  getTemplate: vi.fn(),
  listSubmissionPage: vi.fn(),
  toDetailSigners: toDetailSignersMock,
}));
vi.mock('@/lib/services/esign/send-checks', () => ({
  inspectStoredPdf: vi.fn().mockResolvedValue({ pageCount: 1 }),
  assertFieldsOnPages: vi.fn(),
}));
vi.mock('@/lib/services/esign-pdf-service', async () => ({
  loadStarterFontBytes: (
    await vi.importActual<typeof import('../../src/lib/services/esign-pdf-service')>('../../src/lib/services/esign-pdf-service')
  ).loadStarterFontBytes,
  uploadStarterDocument: uploadStarterDocumentMock,
  deleteStarterDocument: deleteStarterDocumentMock,
}));
vi.mock('@/lib/api/keyed-rate-limit', () => ({ consumeKeyedRateLimit: consumeKeyedRateLimitMock }));
vi.mock('@propertypro/db', () => ({
  communities: { id: 'communities.id' },
  esignEvents: {},
  esignSigners: {},
  esignSubmissions: { table: 'esign_submissions' },
  createScopedClient: () => ({
    selectFrom: (table: { table?: string }) =>
      Promise.resolve(table?.table === 'esign_submissions' ? requestRowsMock() : communityRowMock()),
  }),
  downloadStorageObject: vi.fn(),
  deleteStorageObject: vi.fn(),
}));
vi.mock('@propertypro/db/filters', () => ({ eq: () => ({}), and: () => ({}) }));
vi.mock('@propertypro/db/unsafe', () => ({ createUnscopedClient: vi.fn(() => ({})) }));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminClient: vi.fn() }));

const { renderedReferences } = vi.hoisted(() => ({ renderedReferences: [] as Array<string | null> }));
// The real service, with the reference each drawing was given recorded.
vi.mock('@/lib/services/esign/starter-render', async () => {
  const actual = await vi.importActual<typeof import('../../src/lib/services/esign/starter-render')>(
    '../../src/lib/services/esign/starter-render',
  );
  return {
    ...actual,
    renderStarterForCommunity: (...args: Parameters<typeof actual.renderStarterForCommunity>) => {
      renderedReferences.push(args[3]);
      return actual.renderStarterForCommunity(...args);
    },
  };
});

import { POST as SEND } from '../../src/app/api/v1/esign/submissions/route';
import { externalIdForRequestKey } from '../../src/lib/esign/request-id';
import { POST as PREVIEW } from '../../src/app/api/v1/esign/starters/[key]/preview/route';
import { wordingFingerprint } from '../../src/lib/esign/starters/fingerprint';
import { STARTER_FORMS } from '../../src/lib/esign/starters/definitions';
import { STARTER_TERMS_VERSION } from '../../src/lib/esign/starters/terms';

const COMMUNITY_ID = 7;
const STORED_PATH = `communities/${COMMUNITY_ID}/esign-starters/0f0f.pdf`;
const membership = (isDemo: boolean) => ({
  userId: 'manager-1',
  communityId: COMMUNITY_ID,
  role: 'property_manager',
  isAdmin: true,
  isUnitOwner: false,
  communityType: 'condo_718',
  isDemo,
});

function post(url: string, body: unknown) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

const RULES = {
  key: 'rules-receipt',
  termsAccepted: STARTER_TERMS_VERSION,
  unit: ' 304 ',
  details: {
    documents: JSON.stringify([['Declaration of condominium', 'March 2025'], ['Bylaws', '']]),
    dateGiven: '2026-12-05',
    givenBy: 'Dana Ruiz, community manager',
    howGiven: 'email',
  },
};
const sendBody = (overrides: Record<string, unknown> = {}) => ({
  communityId: COMMUNITY_ID,
  starter: RULES,
  signers: [{ email: 'maria@example.com', name: 'Maria  Pena', role: 'resident', sortOrder: 0 }],
  signingOrder: 'parallel',
  sendEmail: true,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  requireAuthenticatedUserIdMock.mockResolvedValue('manager-1');
  requireCommunityMembershipMock.mockResolvedValue(membership(false));
  requireEsignSendMock.mockResolvedValue(undefined);
  assertNotDemoGraceMock.mockResolvedValue(undefined);
  findReplayedSubmissionMock.mockResolvedValue(null);
  consumeKeyedRateLimitMock.mockResolvedValue({ allowed: true, remaining: 10, limit: 30, retryAfter: 0 });
  communityRowMock.mockReturnValue([
    { id: COMMUNITY_ID, name: 'Sunset Condos', communityType: 'condo_718', addressLine1: '100 Ocean Drive', city: 'Miami', state: 'FL', zipCode: '33139' },
  ]);
  uploadStarterDocumentMock.mockResolvedValue(STORED_PATH);
  deleteStarterDocumentMock.mockResolvedValue(undefined);
  requestRowsMock.mockReturnValue([]);
  createSubmissionMock.mockResolvedValue({ submission: { id: 41 }, signers: [{ id: 5 }], delivery: null, replayed: false });
  toDetailSignersMock.mockImplementation((rows: Array<{ id: number }>) => rows.map((row) => ({ id: row.id })));
});

describe('POST /api/v1/esign/submissions with a starter form', () => {
  it('draws the form on the server, stores it under the starter folder, and records which words went out', async () => {
    const response = await SEND(post('/api/v1/esign/submissions', sendBody()));
    expect(response.status).toBe(200);

    const pdf = uploadStarterDocumentMock.mock.calls[0]![1] as Uint8Array;
    expect(uploadStarterDocumentMock).toHaveBeenCalledWith(COMMUNITY_ID, expect.any(Uint8Array));
    expect(Buffer.from(pdf.slice(0, 5)).toString('latin1')).toBe('%PDF-');

    const rules = STARTER_FORMS[0]!;
    const [communityId, userId, input] = createSubmissionMock.mock.calls[0]!;
    expect(communityId).toBe(COMMUNITY_ID);
    expect(userId).toBe('manager-1');
    expect(input.templateId).toBeUndefined();
    expect(input.document).toMatchObject({ name: 'Receipt for Association Documents', sourceDocumentPath: STORED_PATH });
    expect(input.document.fieldsSchema.fields.map((f: { id: string }) => f.id)).toEqual(['got_documents', 'signature', 'date_signed']);
    expect(input.starter).toEqual({
      key: 'rules-receipt',
      code: 'RR-1',
      communityType: 'condo_718',
      fingerprint: wordingFingerprint(rules, 'condo_718'),
      termsVersion: STARTER_TERMS_VERSION,
      unit: '304',
      details: RULES.details,
    });
    // The name printed on the form is the name the request records.
    expect(input.signers).toEqual([{ email: 'maria@example.com', name: 'Maria Pena', role: 'resident', sortOrder: 0 }]);
    expect(input.messageSubject).toBe('Receipt for Association Documents, Maria Pena, Unit 304');
    expect(input.messageBody).toContain('You tick: I received a copy of each document listed in Part 2.');
    expect(input.messageBody).toContain('Document: Declaration of condominium, Edition or date: March 2025');
    // The form prints its reference before the request exists, so a send always has a request key.
    expect(input.requestKey).toEqual(expect.any(String));
    expect(deleteStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('prints the reference of the id the request is stored under, with a key given or not', async () => {
    const referenceOf = (key: string) => {
      const id = externalIdForRequestKey(COMMUNITY_ID, 'manager-1', key).toUpperCase();
      return `R-${id.slice(0, 4)}-${id.slice(4, 8)}`;
    };
    renderedReferences.length = 0;
    await SEND(post('/api/v1/esign/submissions', sendBody({ requestKey: '6f1c2a9e-1111-4a2b-9c3d-0e5f6a7b8c9d' })));
    await SEND(post('/api/v1/esign/submissions', sendBody()));
    const [given, generated] = createSubmissionMock.mock.calls.map((call) => call[2].requestKey as string);
    expect(given).toBe('6f1c2a9e-1111-4a2b-9c3d-0e5f6a7b8c9d');
    expect(renderedReferences).toEqual([referenceOf(given!), referenceOf(generated!)]);
  });

  it("keeps the manager's own subject and puts their message before the form's text", async () => {
    await SEND(post('/api/v1/esign/submissions', sendBody({ messageSubject: 'Welcome packet', messageBody: 'Welcome home.' })));
    const input = createSubmissionMock.mock.calls[0]![2];
    expect(input.messageSubject).toBe('Welcome packet');
    expect(input.messageBody.startsWith('Welcome home.\n\nThe form, as text:')).toBe(true);
  });

  it('sends in a real community and in a demo alike: there is no attorney gate', async () => {
    expect((await SEND(post('/api/v1/esign/submissions', sendBody()))).status).toBe(200);
    requireCommunityMembershipMock.mockResolvedValue(membership(true));
    expect((await SEND(post('/api/v1/esign/submissions', sendBody()))).status).toBe(200);
    expect(createSubmissionMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['no agreement to the terms', undefined],
    ['an older version of the terms', '2026-01-01'],
    ['true instead of a version', true],
  ])('refuses a send with %s, before anything is drawn or stored', async (_name, termsAccepted) => {
    const response = await SEND(post('/api/v1/esign/submissions', sendBody({ starter: { ...RULES, termsAccepted } })));
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain('Agree to the starter form terms before sending.');
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  it('refuses the move report in a condo', async () => {
    const response = await SEND(
      post('/api/v1/esign/submissions', sendBody({ starter: { key: 'move-report', termsAccepted: STARTER_TERMS_VERSION, unit: '1', details: {} } })),
    );
    expect(response.status).toBe(422);
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('refuses two signers, or a signer in another role', async () => {
    const two = await SEND(
      post('/api/v1/esign/submissions', sendBody({
        signers: [
          { email: 'a@example.com', name: 'A', role: 'resident', sortOrder: 0 },
          { email: 'b@example.com', name: 'B', role: 'resident', sortOrder: 1 },
        ],
      })),
    );
    expect(two.status).toBe(400);
    const owner = await SEND(
      post('/api/v1/esign/submissions', sendBody({ signers: [{ email: 'a@example.com', name: 'A', role: 'owner', sortOrder: 0 }] })),
    );
    expect(owner.status).toBe(400);
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('refuses a detail over its limit, naming it, before anything is stored', async () => {
    const response = await SEND(
      post('/api/v1/esign/submissions', sendBody({ starter: { ...RULES, details: { ...RULES.details, givenBy: 'x'.repeat(61) } } })),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.details.fields).toEqual([
      { field: 'givenBy', message: 'Given by can be at most 60 characters.' },
    ]);
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('takes the file back when the request cannot be written', async () => {
    createSubmissionMock.mockRejectedValueOnce(new Error('database down'));
    const response = await SEND(post('/api/v1/esign/submissions', sendBody()));
    expect(response.status).toBe(500);
    expect(deleteStarterDocumentMock).toHaveBeenCalledWith(STORED_PATH);
  });

  it('keeps the file when the error came after a request already holds it', async () => {
    createSubmissionMock.mockRejectedValueOnce(new Error('connection reset after commit'));
    requestRowsMock.mockReturnValue([{ id: 41 }]);
    const response = await SEND(post('/api/v1/esign/submissions', sendBody()));
    expect(response.status).toBe(500);
    expect(deleteStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('emails the resident as the request asked, in a demo too', async () => {
    requireCommunityMembershipMock.mockResolvedValue(membership(true));
    await SEND(post('/api/v1/esign/submissions', sendBody({ sendEmail: true })));
    await SEND(post('/api/v1/esign/submissions', sendBody({ sendEmail: false })));
    expect(createSubmissionMock.mock.calls.map((call) => call[2].sendEmail)).toEqual([true, false]);
  });

  it('refuses more details than any form takes', async () => {
    const details = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 'x']));
    const response = await SEND(post('/api/v1/esign/submissions', sendBody({ starter: { ...RULES, details } })));
    expect(response.status).toBe(400);
    // Refused by the contract, before the handler spends any budget or draws anything.
    expect(requireAuthenticatedUserIdMock).not.toHaveBeenCalled();
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it("takes the file back when a repeated press finds the first press's request", async () => {
    createSubmissionMock.mockResolvedValueOnce({ submission: { id: 40 }, signers: [{ id: 4 }], delivery: null, replayed: true });
    await SEND(post('/api/v1/esign/submissions', sendBody({ requestKey: '9b2f0b7e-5c55-4d8f-9a53-2f4b8a6c1d10' })));
    expect(deleteStarterDocumentMock).toHaveBeenCalledWith(STORED_PATH);
  });

  it('checks the send gate before drawing anything', async () => {
    const { ForbiddenError } = await import('../../src/lib/api/errors');
    requireEsignSendMock.mockRejectedValueOnce(new ForbiddenError('No'));
    const response = await SEND(post('/api/v1/esign/submissions', sendBody()));
    expect(response.status).toBe(403);
    expect(consumeKeyedRateLimitMock).not.toHaveBeenCalled();
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('refuses a person drawing forms faster than the limit', async () => {
    consumeKeyedRateLimitMock.mockResolvedValueOnce({ allowed: false, remaining: 0, limit: 30, retryAfter: 12 });
    const response = await SEND(post('/api/v1/esign/submissions', sendBody()));
    expect(response.status).toBe(429);
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('refuses a body naming both a starter and a template', async () => {
    const response = await SEND(post('/api/v1/esign/submissions', sendBody({ templateId: 3 })));
    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });

  it('never lets a one-off document name a stored starter form as its source', async () => {
    const response = await SEND(
      post('/api/v1/esign/submissions', sendBody({
        starter: undefined,
        document: {
          name: 'Reused',
          sourceDocumentPath: STORED_PATH,
          fieldsSchema: { version: 1, signerRoles: ['resident'], fields: [] },
        },
      })),
    );
    expect(response.status).toBe(400);
    expect(createSubmissionMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/esign/starters/[key]/preview', () => {
  const previewBody = { communityId: COMMUNITY_ID, signerName: 'Maria Pena', unit: '304', details: RULES.details };
  const call = (key: string, body: unknown) =>
    PREVIEW(post(`/api/v1/esign/starters/${key}/preview`, body), { params: Promise.resolve({ key }) });

  it('answers the drawn PDF as base64 and stores nothing', async () => {
    const response = await call('rules-receipt', previewBody);
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.title).toBe('Receipt for Association Documents');
    expect(data).not.toHaveProperty('draft');
    expect(data.fingerprint).toBe(wordingFingerprint(STARTER_FORMS[0]!, 'condo_718'));
    expect(Buffer.from(data.pdfBase64, 'base64').subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(uploadStarterDocumentMock).not.toHaveBeenCalled();
  });

  it('applies the same gates as a send', async () => {
    const { ForbiddenError } = await import('../../src/lib/api/errors');
    requireEsignSendMock.mockRejectedValueOnce(new ForbiddenError('No'));
    expect((await call('rules-receipt', previewBody)).status).toBe(403);

    expect((await call('move-report', previewBody)).status).toBe(422);

    expect((await call('no-such-form', previewBody)).status).toBe(404);
    expect(assertNotDemoGraceMock).toHaveBeenCalledWith(COMMUNITY_ID);
  });
});
