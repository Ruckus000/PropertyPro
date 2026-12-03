import { vi, describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------

const {
  getSignerContextMock,
  signerContextCanActMock,
  submitSignatureMock,
  declineSigningMock,
  cancelSubmissionMock,
  getConsentStatusMock,
  revokeConsentMock,
  sendReminderMock,
  requireAuthenticatedUserIdMock,
  requireCommunityMembershipMock,
  createPresignedDownloadUrlMock,
  parseCommunityIdFromQueryMock,
  parseCommunityIdFromBodyMock,
  requireEsignReadPermissionMock,
  requireEsignWritePermissionMock,
  requireEsignSendMock,
  requireEsignRecordReadMock,
  getTemplateMock,
  getSignedCopyInfoMock,
  resolveRequestSenderMock,
} = vi.hoisted(() => ({
  getSignerContextMock: vi.fn(),
  signerContextCanActMock: vi.fn(),
  submitSignatureMock: vi.fn(),
  declineSigningMock: vi.fn(),
  cancelSubmissionMock: vi.fn(),
  getConsentStatusMock: vi.fn(),
  revokeConsentMock: vi.fn(),
  sendReminderMock: vi.fn(),
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
  createPresignedDownloadUrlMock: vi.fn(),
  parseCommunityIdFromQueryMock: vi.fn(),
  parseCommunityIdFromBodyMock: vi.fn(),
  requireEsignReadPermissionMock: vi.fn(),
  requireEsignWritePermissionMock: vi.fn(),
  requireEsignSendMock: vi.fn(),
  requireEsignRecordReadMock: vi.fn(),
  getTemplateMock: vi.fn(),
  getSignedCopyInfoMock: vi.fn(),
  resolveRequestSenderMock: vi.fn(),
}));

// Mock the esign service
vi.mock('@/lib/services/esign-service', async () => ({
  // The real rule: whether a long-closed request still names a contact is the
  // route's behavior, so it is not replaced here.
  isLongClosed: (await vi.importActual<typeof import('../../src/lib/services/esign/notifications')>(
    '../../src/lib/services/esign/notifications',
  )).isLongClosed,
  getSignerContext: getSignerContextMock,
  getCancelReason: vi.fn().mockResolvedValue(null),
  askedForPaper: vi.fn().mockResolvedValue(false),
  getCodeState: vi.fn().mockReturnValue({ required: false, sentTo: 'a•••@test.com', codeOut: false, resendIn: 0, lockedOut: false }),
  maskEmail: (email: string) => `•••${email.slice(email.lastIndexOf('@'))}`,
  signerContextCanAct: signerContextCanActMock,
  submitSignature: submitSignatureMock,
  declineSigning: declineSigningMock,
  cancelSubmission: cancelSubmissionMock,
  getConsentStatus: getConsentStatusMock,
  revokeConsent: revokeConsentMock,
  sendReminder: sendReminderMock,
  getTemplate: getTemplateMock,
  getSignedCopyInfo: getSignedCopyInfoMock,
  resolveRequestSender: resolveRequestSenderMock,
}));

// Mock auth
vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

vi.mock('@/lib/api/community-membership', () => ({
  requireCommunityMembership: requireCommunityMembershipMock,
}));

// Mock db
vi.mock('@propertypro/db', () => ({
  createPresignedDownloadUrl: createPresignedDownloadUrlMock,
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: vi.fn(() => ({})),
}));

// Mock finance request helpers
vi.mock('@/lib/finance/request', () => ({
  parseCommunityIdFromQuery: parseCommunityIdFromQueryMock,
  parseCommunityIdFromBody: parseCommunityIdFromBodyMock,
}));

// Mock esign route helpers
vi.mock('@/lib/esign/esign-route-helpers', () => ({
  requireEsignReadPermission: requireEsignReadPermissionMock,
  requireEsignWritePermission: requireEsignWritePermissionMock,
  requireEsignSend: requireEsignSendMock,
  requireEsignRecordRead: requireEsignRecordReadMock,
}));

// Mock error handler to pass through
vi.mock('@/lib/api/error-handler', () => ({
  withErrorHandler: (handler: unknown) => handler,
}));

vi.mock('@/lib/api/errors', () => ({
  BadRequestError: class BadRequestError extends Error {
    constructor(msg: string) { super(msg); this.name = 'BadRequestError'; }
  },
  ValidationError: class ValidationError extends Error {
    constructor(msg: string) { super(msg); this.name = 'ValidationError'; }
  },
}));

vi.mock('@/lib/api/zod/error-formatter', () => ({
  formatZodErrors: vi.fn(() => ({})),
}));

// Mock subscription guard
vi.mock('@/lib/middleware/subscription-guard', () => ({
  requireActiveSubscriptionForMutation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/middleware/plan-guard', () => ({
  requirePlanFeature: vi.fn().mockResolvedValue(undefined),
}));


vi.mock('@/lib/middleware/demo-grace-guard', () => ({ assertNotDemoGrace: vi.fn().mockResolvedValue(undefined) }));
// ---------------------------------------------------------------------------
// Import routes after mocks
// ---------------------------------------------------------------------------

import { GET as signingGET, POST as signingPOST } from '../../src/app/api/v1/esign/sign/[submissionExternalId]/[slug]/route';
import { GET as consentGET, DELETE as consentDELETE } from '../../src/app/api/v1/esign/consent/route';
import { POST as cancelPOST } from '../../src/app/api/v1/esign/submissions/[id]/cancel/route';
import { POST as remindPOST } from '../../src/app/api/v1/esign/submissions/[id]/remind/route';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type NextRequestInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function makeRequest(url: string, opts?: NextRequestInit) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), opts);
}

function makeRouteParams(params: Record<string, string>) {
  return { params: Promise.resolve(params) };
}

const defaultMembership = {
  userId: 'user-1',
  communityId: 1,
  role: 'board_member',
  isAdmin: true,
  isUnitOwner: false,
  displayTitle: 'Board Member',
  presetKey: 'board_member',
  permissions: {
    resources: {
      esign: { read: true, write: true },
      documents: { read: true, write: true },
      meetings: { read: true, write: true },
      announcements: { read: true, write: true },
      compliance: { read: true, write: true },
      residents: { read: true, write: true },
      financial: { read: true, write: true },
      maintenance: { read: true, write: true },
      violations: { read: true, write: true },
      leases: { read: true, write: true },
      contracts: { read: true, write: true },
      polls: { read: true, write: true },
      settings: { read: true, write: true },
      audit: { read: true, write: true },
      arc_submissions: { read: true, write: true },
      work_orders: { read: true, write: true },
      amenities: { read: true, write: true },
      packages: { read: true, write: true },
      visitors: { read: true, write: true },
      calendar_sync: { read: true, write: true },
      accounting: { read: true, write: true },
      finances: { read: true, write: true },
    },
  },
  communityType: 'condo_718',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('E-Sign Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signerContextCanActMock.mockReturnValue(true);
    requireAuthenticatedUserIdMock.mockResolvedValue('user-1');
    requireCommunityMembershipMock.mockResolvedValue(defaultMembership);
    parseCommunityIdFromQueryMock.mockReturnValue(1);
    parseCommunityIdFromBodyMock.mockReturnValue(1);
    resolveRequestSenderMock.mockResolvedValue(null);
    getSignedCopyInfoMock.mockResolvedValue({ state: 'none', until: null, emailed: false, willEmail: true });
  });

  // =========================================================================
  // Signing GET route
  // =========================================================================

  describe('GET /api/v1/esign/sign/[submissionExternalId]/[slug]', () => {
    it('returns pdfUrl (presigned URL, not raw storage path)', async () => {
      const presignedUrl = 'https://supabase.storage/signed-url?token=abc';
      createPresignedDownloadUrlMock.mockResolvedValue(presignedUrl);

      getSignerContextMock.mockResolvedValue({
        signer: {
          id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice',
          role: 'signer', status: 'opened',
        },
        submission: {
          externalId: 'sub-ext', messageSubject: null, messageBody: null,
          expiresAt: null,
        },
        template: {
          name: 'Template', description: null,
          sourceDocumentPath: 'communities/1/esign/template.pdf',
          fieldsSchema: {
            version: 1,
            signerRoles: ['signer'],
            fields: [
              { id: 'f1', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 20, width: 30, height: 5, required: true },
            ],
          },
        },
        sourceDocumentPath: 'communities/1/esign/template.pdf',
        fieldsSchema: {
          version: 1,
          signerRoles: ['signer'],
          fields: [
            { id: 'f1', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 20, width: 30, height: 5, required: true },
          ],
        },
        isWaiting: false,
        waitingFor: null,
      });

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug');
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingGET(req, context);
      const json = await response.json();

      // Should contain the presigned URL, not the raw path
      expect(json.data.pdfUrl).toBe(presignedUrl);
      expect(getSignerContextMock).toHaveBeenCalledWith('test-slug', 'sub-ext', {
        markOpened: { ipAddress: 'unknown', userAgent: 'unknown' },
        accessToken: null,
      });
      expect(createPresignedDownloadUrlMock).toHaveBeenCalledWith(
        'documents',
        'communities/1/esign/template.pdf',
      );
    });

    it('returns null pdfUrl when template has no sourceDocumentPath', async () => {
      getSignerContextMock.mockResolvedValue({
        signer: {
          id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice',
          role: 'signer', status: 'opened',
        },
        submission: {
          externalId: 'sub-ext', messageSubject: null, messageBody: null,
          expiresAt: null,
        },
        template: {
          name: 'Template', description: null,
          sourceDocumentPath: null,
          fieldsSchema: {
            version: 1, signerRoles: ['signer'], fields: [],
          },
        },
        sourceDocumentPath: null,
        fieldsSchema: { version: 1, signerRoles: ['signer'], fields: [] },
        isWaiting: false,
        waitingFor: null,
      });

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug');
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingGET(req, context);
      const json = await response.json();

      expect(json.data.pdfUrl).toBeNull();
      expect(createPresignedDownloadUrlMock).not.toHaveBeenCalled();
    });

    it('filters fields by signer role', async () => {
      getSignerContextMock.mockResolvedValue({
        signer: {
          id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice',
          role: 'signer', status: 'opened',
        },
        submission: {
          externalId: 'sub-ext', messageSubject: null, messageBody: null,
          expiresAt: null,
        },
        template: {
          name: 'Template', description: null, sourceDocumentPath: null,
          fieldsSchema: {
            version: 1,
            signerRoles: ['signer', 'witness'],
            fields: [
              { id: 'f1', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 20, width: 30, height: 5, required: true },
              { id: 'f2', type: 'signature', signerRole: 'witness', page: 0, x: 10, y: 50, width: 30, height: 5, required: true },
              { id: 'f3', type: 'text', signerRole: 'signer', page: 0, x: 10, y: 70, width: 30, height: 5, required: true },
            ],
          },
        },
        sourceDocumentPath: null,
        fieldsSchema: {
          version: 1,
          signerRoles: ['signer', 'witness'],
          fields: [
            { id: 'f1', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 20, width: 30, height: 5, required: true },
            { id: 'f2', type: 'signature', signerRole: 'witness', page: 0, x: 10, y: 50, width: 30, height: 5, required: true },
            { id: 'f3', type: 'text', signerRole: 'signer', page: 0, x: 10, y: 70, width: 30, height: 5, required: true },
          ],
        },
        isWaiting: false,
        waitingFor: null,
      });

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug');
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingGET(req, context);
      const json = await response.json();

      // Should only include fields for 'signer' role, not 'witness'
      expect(json.data.fields).toHaveLength(2);
      expect(json.data.fields.every((f: { signerRole: string }) => f.signerRole === 'signer')).toBe(true);
    });

    it('adds the community, sender and document name to the response', async () => {
      getSignerContextMock.mockResolvedValue({
        signer: { id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice', role: 'signer', status: 'opened' },
        submission: { externalId: 'sub-ext', messageSubject: 'Proxy form', messageBody: null, expiresAt: null },
        template: null,
        sourceDocumentPath: null,
        fieldsSchema: { version: 1, signerRoles: ['signer'], fields: [] },
        isWaiting: false,
        waitingFor: null,
        community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
        documentName: 'Proxy form',
      });
      resolveRequestSenderMock.mockResolvedValue({
        userId: 'u1',
        name: 'Pat Manager',
        email: 'pat@example.test',
        isRequester: true,
      });

      const response = await signingGET(
        makeRequest('/api/v1/esign/sign/sub-ext/test-slug'),
        makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }),
      );
      const json = await response.json();

      expect(json.data.community).toEqual({ name: 'Sunset Condos', timeZone: 'America/New_York' });
      expect(json.data.sender).toEqual({ name: 'Pat Manager', email: 'pat@example.test', isRequester: true });
      expect(json.data.documentName).toBe('Proxy form');
    });

    it('still serves the page, with no sender, when the sender cannot be looked up', async () => {
      getSignerContextMock.mockResolvedValue({
        signer: { id: 1, communityId: 7, externalId: 'ext-1', email: 'a@test.com', name: 'Alice', role: 'signer', status: 'opened' },
        submission: { externalId: 'sub-ext', createdBy: 'user-9', messageSubject: null, messageBody: null, expiresAt: null },
        template: null,
        sourceDocumentPath: null,
        fieldsSchema: { version: 1, signerRoles: ['signer'], fields: [] },
        isWaiting: false,
        waitingFor: null,
        community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
        documentName: 'Proxy form',
      });
      resolveRequestSenderMock.mockRejectedValue(new Error('db down'));

      const response = await signingGET(
        makeRequest('/api/v1/esign/sign/sub-ext/test-slug'),
        makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }),
      );
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.data.sender).toBeNull();
      // Asked about the community and the request's creator, nothing from the link.
      expect(resolveRequestSenderMock).toHaveBeenCalledWith(7, 'user-9');
    });

    describe('who a signer is shown to reply to, as the request ages', () => {
      const DAY = 24 * 3600 * 1000;
      const ago = (days: number) => new Date(Date.now() - days * DAY);
      const given = (submission: Record<string, unknown>) => {
        getSignerContextMock.mockResolvedValue({
          signer: { id: 1, communityId: 7, externalId: 'ext-1', email: 'a@test.com', name: 'Alice', role: 'signer', status: 'completed' },
          submission: {
            externalId: 'sub-ext', createdBy: 'user-9', messageSubject: null, messageBody: null,
            expiresAt: null, completedAt: null, updatedAt: ago(100), ...submission,
          },
          template: null,
          sourceDocumentPath: null,
          fieldsSchema: { version: 1, signerRoles: ['signer'], fields: [] },
          isWaiting: false,
          waitingFor: null,
          community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
          documentName: 'Proxy form',
        });
        resolveRequestSenderMock.mockResolvedValue({ userId: 'u', name: 'Pat', email: 'pat@example.test', isRequester: true });
      };
      const senderOf = async () => {
        const response = await signingGET(
          makeRequest('/api/v1/esign/sign/sub-ext/test-slug'),
          makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }),
        );
        return (await response.json()).data.sender;
      };

      it.each(['completed', 'declined', 'cancelled', 'expired'])(
        'names nobody once a %s request closed more than 30 days ago, and does not even look',
        async (status) => {
          given({ status, effectiveStatus: status, updatedAt: ago(31), completedAt: status === 'completed' ? ago(31) : null });
          expect(await senderOf()).toBeNull();
          expect(resolveRequestSenderMock).not.toHaveBeenCalled();
        },
      );

      it('still names them 29 days after, and takes the latest of its dates', async () => {
        given({ status: 'completed', effectiveStatus: 'completed', updatedAt: ago(40), completedAt: ago(29) });
        expect(await senderOf()).toMatchObject({ email: 'pat@example.test' });
        given({ status: 'cancelled', effectiveStatus: 'cancelled', updatedAt: ago(29), completedAt: null, expiresAt: ago(90) });
        expect(await senderOf()).toMatchObject({ email: 'pat@example.test' });
      });

      it.each(['pending', 'processing'])('always names them while the request is %s, however old', async (status) => {
        given({ status, effectiveStatus: status, updatedAt: ago(400) });
        expect(await senderOf()).toMatchObject({ name: 'Pat' });
      });
    });

    it("adds the signer's own copy status to the response", async () => {
      getSignerContextMock.mockResolvedValue({
        signer: { id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice', role: 'signer', status: 'completed' },
        submission: { externalId: 'sub-ext', messageSubject: null, messageBody: null, expiresAt: null },
        template: null,
        sourceDocumentPath: null,
        fieldsSchema: { version: 1, signerRoles: ['signer'], fields: [] },
        isWaiting: false,
        waitingFor: null,
        community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
        documentName: 'Proxy form',
      });
      const copy = { state: 'available', until: '2026-12-30T12:00:00.000Z', emailed: true, willEmail: true };
      getSignedCopyInfoMock.mockResolvedValue(copy);

      const response = await signingGET(
        makeRequest('/api/v1/esign/sign/sub-ext/test-slug'),
        makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }),
      );
      const json = await response.json();

      expect(json.data.copy).toEqual(copy);
      expect(getSignedCopyInfoMock).toHaveBeenCalledTimes(1);
    });

    it('serves no document and no fields to a signer who can no longer act', async () => {
      signerContextCanActMock.mockReturnValue(false);
      createPresignedDownloadUrlMock.mockResolvedValue('https://supabase.storage/signed-url');
      const schema = {
        version: 1,
        signerRoles: ['signer'],
        fields: [
          { id: 'f1', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 20, width: 30, height: 5, required: true },
        ],
      };
      getSignerContextMock.mockResolvedValue({
        signer: { id: 1, externalId: 'ext-1', email: 'a@test.com', name: 'Alice', role: 'signer', status: 'completed' },
        submission: { externalId: 'sub-ext', messageSubject: null, messageBody: null, expiresAt: null },
        template: null,
        sourceDocumentPath: 'communities/1/esign/template.pdf',
        fieldsSchema: schema,
        isWaiting: false,
        waitingFor: null,
        community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
        documentName: 'Document for signature',
      });

      const response = await signingGET(
        makeRequest('/api/v1/esign/sign/sub-ext/test-slug'),
        makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }),
      );
      const json = await response.json();

      expect(json.data.pdfUrl).toBeNull();
      expect(json.data.fields).toEqual([]);
      expect(createPresignedDownloadUrlMock).not.toHaveBeenCalled();
    });

    it('rejects an empty slug param', async () => {
      const req = makeRequest('/api/v1/esign/sign/sub-ext/');
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: '' });

      await expect(signingGET(req, context)).rejects.toThrow();
      expect(getSignerContextMock).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // Signing POST route
  // =========================================================================

  describe('POST /api/v1/esign/sign/[submissionExternalId]/[slug]', () => {
    it('submits valid signature and returns success', async () => {
      submitSignatureMock.mockResolvedValue({ success: true });

      const body = {
        signedValues: {
          f1: {
            fieldId: 'f1',
            type: 'signature',
            value: 'data:image/png;base64,abc',
            signedAt: '2026-01-01T00:00:00Z',
          },
        },
        consentGiven: true,
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '192.168.1.1',
          'user-agent': 'TestBrowser/1.0',
        },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingPOST(req, context);
      const json = await response.json();

      expect(json.data.success).toBe(true);
      expect(submitSignatureMock).toHaveBeenCalledWith(
        'test-slug',
        expect.objectContaining({ consentGiven: true }),
        '192.168.1.1',
        'TestBrowser/1.0',
        'sub-ext',
        null,
      );
    });

    it('accepts an empty signedValues payload, which an all-optional layout submits', async () => {
      submitSignatureMock.mockResolvedValue({ success: true });
      const body = {
        signedValues: {},
        consentGiven: true,
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingPOST(req, context);
      expect((await response.json()).data.success).toBe(true);
      expect(submitSignatureMock).toHaveBeenCalledWith(
        'test-slug',
        { signedValues: {}, consentGiven: true },
        'unknown',
        'unknown',
        'sub-ext',
        null,
      );
    });

    it('rejects a signature value over the size limit', async () => {
      const body = {
        signedValues: {
          f1: {
            fieldId: 'f1',
            type: 'signature',
            value: `data:image/png;base64,${'A'.repeat(400_001)}`,
            signedAt: '2026-01-01T00:00:00Z',
          },
        },
        consentGiven: true,
      };
      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      await expect(signingPOST(req, context)).rejects.toThrow();
      expect(submitSignatureMock).not.toHaveBeenCalled();
    });

    it('accepts a date_entry value', async () => {
      submitSignatureMock.mockResolvedValue({ success: true });
      const body = {
        signedValues: {
          d1: { fieldId: 'd1', type: 'date_entry', value: '2026-11-30', signedAt: '2026-01-01T00:00:00Z' },
        },
        consentGiven: true,
      };
      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      await signingPOST(req, context);
      expect(submitSignatureMock).toHaveBeenCalled();
    });

    it('rejects payload missing consentGiven', async () => {
      const body = {
        signedValues: {
          f1: { fieldId: 'f1', type: 'signature', value: 'sig', signedAt: '2026-01-01T00:00:00Z' },
        },
        // consentGiven is missing
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      // Should throw ValidationError since consentGiven is missing and it's not a decline action
      await expect(signingPOST(req, context)).rejects.toThrow();
    });

    it('rejects payload with consentGiven=false', async () => {
      const body = {
        signedValues: {
          f1: { fieldId: 'f1', type: 'signature', value: 'sig', signedAt: '2026-01-01T00:00:00Z' },
        },
        consentGiven: false,
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      // z.literal(true) rejects false — and it's not a valid decline either
      await expect(signingPOST(req, context)).rejects.toThrow();
    });

    it('rejects invalid field type in signedValues', async () => {
      const body = {
        signedValues: {
          f1: { fieldId: 'f1', type: 'invalid_type', value: 'sig', signedAt: '2026-01-01T00:00:00Z' },
        },
        consentGiven: true,
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      await expect(signingPOST(req, context)).rejects.toThrow();
    });

    it('handles decline action correctly', async () => {
      declineSigningMock.mockResolvedValue({ success: true });

      const body = {
        action: 'decline',
        reason: 'I do not agree with the terms',
      };

      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' });

      const response = await signingPOST(req, context);
      const json = await response.json();

      expect(json.data.success).toBe(true);
      expect(declineSigningMock).toHaveBeenCalledWith(
        'test-slug',
        'I do not agree with the terms',
        'sub-ext',
        { ipAddress: 'unknown', userAgent: 'unknown' },
        null,
        { onPaper: false },
      );
      expect(submitSignatureMock).not.toHaveBeenCalled();
    });

    it('records "Sign on paper instead" as a decline that says so', async () => {
      declineSigningMock.mockResolvedValue({ success: true });
      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify({ action: 'paper', reason: 'Call me at home' }),
        headers: { 'content-type': 'application/json' },
      });
      const response = await signingPOST(req, makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }));

      expect(response.status).toBe(200);
      expect(declineSigningMock).toHaveBeenCalledWith(
        'test-slug',
        'Call me at home',
        'sub-ext',
        { ipAddress: 'unknown', userAgent: 'unknown' },
        null,
        { onPaper: true },
      );
      expect(submitSignatureMock).not.toHaveBeenCalled();
    });

    it('passes the consent version the page showed to the service', async () => {
      submitSignatureMock.mockResolvedValue({ success: true, signerStatus: 'completed', submissionStatus: 'pending' });
      const req = makeRequest('/api/v1/esign/sign/sub-ext/test-slug', {
        method: 'POST',
        body: JSON.stringify({ signedValues: {}, consentGiven: true, consentVersion: '2026-12-02' }),
        headers: { 'content-type': 'application/json' },
      });
      await signingPOST(req, makeRouteParams({ submissionExternalId: 'sub-ext', slug: 'test-slug' }));

      expect(submitSignatureMock).toHaveBeenCalledWith(
        'test-slug',
        expect.objectContaining({ consentVersion: '2026-12-02' }),
        'unknown',
        'unknown',
        'sub-ext',
        null,
      );
    });
  });

  // =========================================================================
  // Consent GET/DELETE routes
  // =========================================================================

  describe('GET /api/v1/esign/consent', () => {
    it('returns consent status for authenticated user', async () => {
      getConsentStatusMock.mockResolvedValue({
        hasActiveConsent: true,
        givenAt: new Date('2026-01-15'),
      });

      const req = makeRequest('/api/v1/esign/consent?communityId=1');

      const response = await consentGET(req);
      const json = await response.json();

      expect(json.data.hasActiveConsent).toBe(true);
      expect(requireEsignReadPermissionMock).toHaveBeenCalled();
    });
  });

  describe('DELETE /api/v1/esign/consent', () => {
    it('revokes consent and checks write permission', async () => {
      revokeConsentMock.mockResolvedValue(undefined);

      const req = makeRequest('/api/v1/esign/consent?communityId=1', {
        method: 'DELETE',
        headers: { 'x-request-id': 'req-123' },
      });

      const response = await consentDELETE(req);
      const json = await response.json();

      expect(json.data.success).toBe(true);
      expect(requireEsignWritePermissionMock).toHaveBeenCalled();
      expect(revokeConsentMock).toHaveBeenCalledWith(1, 'user-1', 'req-123');
    });
  });

  describe('POST /api/v1/esign/submissions/[id]/cancel', () => {
    it('cancels a submission using communityId from the request body', async () => {
      cancelSubmissionMock.mockResolvedValue(undefined);

      const req = makeRequest('/api/v1/esign/submissions/12/cancel', {
        method: 'POST',
        body: JSON.stringify({ communityId: 1 }),
        headers: { 'content-type': 'application/json', 'x-request-id': 'req-999' },
      });
      const context = makeRouteParams({ id: '12' });

      const response = await cancelPOST(req, context);
      const json = await response.json();

      expect(json.data.success).toBe(true);
      expect(cancelSubmissionMock).toHaveBeenCalledWith(1, 'user-1', 12, 'req-999', undefined);
      expect(requireEsignRecordReadMock).toHaveBeenCalledWith(defaultMembership);
    });
  });

  // =========================================================================
  // Remind POST route
  // =========================================================================

  describe('POST /api/v1/esign/submissions/[id]/remind', () => {
    it('passes submissionId from URL params to sendReminder service', async () => {
      sendReminderMock.mockResolvedValue(undefined);

      const body = { communityId: 1, signerId: 42 };
      const req = makeRequest('/api/v1/esign/submissions/10/remind', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', 'x-request-id': 'req-456' },
      });
      const context = makeRouteParams({ id: '10' });

      const response = await remindPOST(req, context);
      const json = await response.json();

      expect(json.data.success).toBe(true);
      // Verify submissionId (10) is passed from URL params
      expect(sendReminderMock).toHaveBeenCalledWith(1, 'user-1', 10, 42, 'req-456');
    });

    it('checks write permission before sending reminder', async () => {
      sendReminderMock.mockResolvedValue(undefined);

      const body = { communityId: 1, signerId: 1 };
      const req = makeRequest('/api/v1/esign/submissions/5/remind', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ id: '5' });

      await remindPOST(req, context);

      expect(requireEsignSendMock).toHaveBeenCalledWith(1, defaultMembership);
    });

    it('rejects invalid submission ID (NaN)', async () => {
      const body = { communityId: 1, signerId: 1 };
      const req = makeRequest('/api/v1/esign/submissions/abc/remind', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ id: 'abc' });

      // Post drain #82: runner Zod-validates params.id. This test file mocks
      // withErrorHandler as a passthrough (line 85-87), so the runner's
      // ContractValidationError bubbles out instead of being caught and
      // converted to a 400 response. Pre-migration threw BadRequestError('Invalid ID').
      await expect(remindPOST(req, context)).rejects.toThrow('Invalid path parameters');
    });

    it('rejects missing signerId in body', async () => {
      const body = { communityId: 1 }; // signerId missing
      const req = makeRequest('/api/v1/esign/submissions/10/remind', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      const context = makeRouteParams({ id: '10' });

      await expect(remindPOST(req, context)).rejects.toThrow();
    });
  });
});
