/**
 * GET /api/v1/esign/sign/[ext]/[slug] for a link whose code has not been
 * entered: the answer must not say what the document is or who it was sent to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  locked: true,
  status: 'pending',
  getSignerContext: vi.fn(),
  presign: vi.fn(async () => 'https://storage.example.test/doc.pdf'),
  cancelReason: vi.fn(async () => null as string | null),
  submit: vi.fn(async () => ({ success: true })),
  decline: vi.fn(async () => ({ success: true })),
}));

vi.mock('@propertypro/db', () => ({ createPresignedDownloadUrl: h.presign }));
vi.mock('@/lib/services/esign-service', () => ({
  getSignerContext: h.getSignerContext,
  signerContextCanAct: () => h.status === 'pending',
  getCodeState: (context: { locked: boolean }) => ({ required: context.locked, sentTo: 'a•••@example.com', codeOut: false, resendIn: 0, lockedOut: false }),
  getCancelReason: h.cancelReason,
  askedForPaper: async () => false,
  maskEmail: () => 'a•••@example.com',
  getSignedCopyInfo: async () => ({ state: 'available', until: '2026-11-11T00:00:00.000Z', emailed: true, willEmail: true }),
  isLongClosed: () => false,
  resolveRequestSender: async () => ({ name: 'Pat Lee', email: 'pat@example.com', isRequester: true }),
  submitSignature: h.submit,
  declineSigning: h.decline,
}));

import { GET, POST } from '../../src/app/api/v1/esign/sign/[submissionExternalId]/[slug]/route';

const params = { params: Promise.resolve({ submissionExternalId: 'ext-1', slug: 'slug-1' }) };
const request = (init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new NextRequest('http://localhost:3000/api/v1/esign/sign/ext-1/slug-1', init);
const body = async () => JSON.stringify((await (await GET(request({ headers: { cookie: 'esign_access=tok' } }), params)).json()).data);

const SECRETS = ['2031-05-05', '2026-11-11', 'owner-role', 'sg-ext', 'Eviction notice', 'Ann Alvarez', 'ann@example.com', 'Bob Ortiz', 'Please sign by Friday', 'Two bedroom lease', 'doc.pdf', 'field-1'];

beforeEach(() => {
  vi.clearAllMocks();
  h.locked = true;
  h.status = 'pending';
  h.cancelReason.mockResolvedValue(null);
  h.getSignerContext.mockImplementation(async () => ({
    signer: { id: 1, externalId: 'sg-ext', communityId: 7, email: 'ann@example.com', name: 'Ann Alvarez', role: 'owner-role', status: 'opened', slug: 'slug-1', codeHash: 'HASH', accessTokenHash: 'HASH' },
    submission: { externalId: 'ext-1', status: h.status, effectiveStatus: h.status, messageSubject: 'Eviction notice', messageBody: 'Please sign by Friday', expiresAt: '2031-05-05T00:00:00.000Z', createdBy: 'u' },
    template: { description: 'Two bedroom lease' },
    fieldsSchema: { fields: [{ id: 'field-1', signerRole: 'owner-role' }] },
    sourceDocumentPath: 'doc.pdf', isWaiting: false, waitingFor: 'Bob Ortiz',
    community: { name: 'Sunset Condos', timeZone: 'UTC' }, documentName: 'Eviction notice', locked: h.locked,
  }));
});

describe('a link whose code has not been entered', () => {
  it.each(['pending', 'cancelled', 'expired', 'declined', 'completed'])('gives nothing away on a %s request', async (status) => {
    h.status = status;
    const text = await body();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    // Exactly what a person stuck on this page needs, and nothing else.
    expect(JSON.parse(text)).toEqual({
      signer: { id: 0, externalId: '', email: 'a•••@example.com', name: null, role: '', status: 'opened' },
      submission: { externalId: 'ext-1', status, effectiveStatus: status, messageSubject: null, messageBody: null, expiresAt: null },
      template: { name: 'this document', description: null },
      community: { name: 'Sunset Condos', timeZone: 'UTC' },
      sender: { name: 'Pat Lee', email: 'pat@example.com', isRequester: true },
      documentName: 'this document',
      pdfUrl: null,
      fields: [],
      isWaiting: false,
      waitingFor: null,
      cancelReason: null,
      onPaper: false,
      access: { required: true, sentTo: 'a•••@example.com', codeOut: false, resendIn: 0, lockedOut: false },
      copy: { state: 'available', until: null, emailed: false, willEmail: false },
    });
    expect(h.presign).not.toHaveBeenCalled();
  });

  it('control: the same link, unlocked, carries all of it', async () => {
    h.locked = false;
    const text = await body();
    for (const secret of SECRETS.filter((value) => value !== 'Bob Ortiz')) expect(text).toContain(secret);
    expect(text).toContain('Bob Ortiz');
  });

  it('never carries a hash or the slug, locked or not', async () => {
    for (const locked of [true, false]) {
      h.locked = locked;
      expect(await body()).not.toMatch(/HASH|slug-1/);
    }
  });

  it('passes the cookie to the lookup, the signature and the decline', async () => {
    await body();
    expect(h.getSignerContext.mock.calls[0]![2]).toMatchObject({ accessToken: 'tok' });
    const send = (payload: unknown) =>
      POST(request({ method: 'POST', headers: { cookie: 'esign_access=tok' }, body: JSON.stringify(payload) }), params);
    await send({ signedValues: {}, consentGiven: true });
    expect((h.submit.mock.calls[0] as unknown[])[5]).toBe('tok');
    await send({ action: 'decline' });
    expect((h.decline.mock.calls[0] as unknown[])[4]).toBe('tok');
  });

  it('a support session can neither read nor sign', async () => {
    const headers = { 'x-support-session-id': '4' };
    expect((await GET(request({ headers }), params)).status).toBe(403);
    expect(h.getSignerContext).not.toHaveBeenCalled();
    const response = await POST(request({ method: 'POST', headers, body: '{"signedValues":{},"consentGiven":true}' }), params);
    expect(response.status).toBe(403);
    expect(h.submit).not.toHaveBeenCalled();
  });

  it("says why the sender canceled, and still loads when that can't be read", async () => {
    h.locked = false;
    h.status = 'cancelled';
    h.cancelReason.mockResolvedValue('Wrong unit number');
    expect(await body()).toContain('Wrong unit number');
    h.cancelReason.mockRejectedValue(new Error('db'));
    expect(JSON.parse(await body()).cancelReason).toBeNull();
  });
});
