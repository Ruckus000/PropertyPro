/**
 * Route unit tests for the four sender actions on one signer:
 *   PATCH .../signers/[signerId]          fix a name or address
 *   POST  .../signers/[signerId]/link     copy their signing link
 *   POST  .../signers/[signerId]/code     resend, waive or require the emailed code
 *   POST  .../signers/[signerId]/resend   send the invitation again
 *
 * Every one runs the same chain: authenticated, not a support session, tenant,
 * not demo grace, member, `requireEsignSend`, then the service.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ForbiddenError } from '../../src/lib/api/errors/ForbiddenError';

const m = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireCommunityMembership: vi.fn(),
  resolveEffectiveCommunityId: vi.fn(),
  requireEsignSend: vi.fn(),
  assertNotDemoGrace: vi.fn(),
  correctSigner: vi.fn(),
  revealLink: vi.fn(),
  resendCode: vi.fn(),
  waiveCode: vi.fn(),
  resendInvitation: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({ requireAuthenticatedUserId: m.requireAuthenticatedUserId }));
vi.mock('@/lib/api/community-membership', () => ({ requireCommunityMembership: m.requireCommunityMembership }));
vi.mock('@/lib/api/tenant-context', () => ({ resolveEffectiveCommunityId: m.resolveEffectiveCommunityId }));
vi.mock('@/lib/esign/esign-route-helpers', () => ({ requireEsignSend: m.requireEsignSend }));
vi.mock('@/lib/middleware/demo-grace-guard', () => ({ assertNotDemoGrace: m.assertNotDemoGrace }));
vi.mock('@/lib/services/esign-service', () => ({
  correctSigner: m.correctSigner,
  revealLink: m.revealLink,
  resendCode: m.resendCode,
  waiveCode: m.waiveCode,
  resendInvitation: m.resendInvitation,
}));

import { PATCH } from '../../src/app/api/v1/esign/submissions/[id]/signers/[signerId]/route';
import { POST as LINK } from '../../src/app/api/v1/esign/submissions/[id]/signers/[signerId]/link/route';
import { POST as CODE } from '../../src/app/api/v1/esign/submissions/[id]/signers/[signerId]/code/route';
import { POST as RESEND } from '../../src/app/api/v1/esign/submissions/[id]/signers/[signerId]/resend/route';

const MEMBERSHIP = { userId: 'user-mgr', communityId: 42, role: 'property_manager', communityType: 'condo_718' };
const SUPPORT = { 'x-support-session-id': 'sess-1', 'x-support-community-id': '42' };

function call(
  handler: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>,
  suffix: string,
  method: 'PATCH' | 'POST',
  body: unknown,
  headers: Record<string, string> = {},
  params: Record<string, string> = { id: '10', signerId: '7' },
) {
  return handler(
    new NextRequest(`http://localhost:3000/api/v1/esign/submissions/10/signers/7${suffix}`, {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-1', ...headers },
    }),
    { params: Promise.resolve(params) },
  );
}

const routes = [
  { name: 'fix', handler: PATCH, suffix: '', method: 'PATCH' as const, body: { communityId: 42, name: 'Priya Raman' }, service: m.correctSigner },
  { name: 'link', handler: LINK, suffix: '/link', method: 'POST' as const, body: { communityId: 42 }, service: m.revealLink },
  { name: 'code', handler: CODE, suffix: '/code', method: 'POST' as const, body: { communityId: 42, action: 'resend' }, service: m.resendCode },
  { name: 'resend', handler: RESEND, suffix: '/resend', method: 'POST' as const, body: { communityId: 42 }, service: m.resendInvitation },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAuthenticatedUserId.mockResolvedValue('user-mgr');
  m.resolveEffectiveCommunityId.mockReturnValue(42);
  m.requireCommunityMembership.mockResolvedValue(MEMBERSHIP);
  m.requireEsignSend.mockResolvedValue(undefined);
  m.assertNotDemoGrace.mockResolvedValue(undefined);
  m.correctSigner.mockResolvedValue({ emailed: true });
  m.revealLink.mockResolvedValue({ url: 'https://app.test/sign/ext/slug' });
  m.resendCode.mockResolvedValue({ sentTo: 's•••@example.test' });
  m.waiveCode.mockResolvedValue(undefined);
  m.resendInvitation.mockResolvedValue(undefined);
});

describe.each(routes)('the $name route: its gates', ({ handler, suffix, method, body, service }) => {
  it('passes through the send gate with the community and the member, then calls the service', async () => {
    const res = await call(handler, suffix, method, body);
    expect(res.status).toBe(200);
    expect(m.assertNotDemoGrace).toHaveBeenCalledWith(42);
    expect(m.requireCommunityMembership).toHaveBeenCalledWith(42, 'user-mgr');
    expect(m.requireEsignSend).toHaveBeenCalledWith(42, MEMBERSHIP);
    expect(service.mock.calls[0]!.slice(0, 4)).toEqual([42, 'user-mgr', 10, 7]);
  });

  it('is refused during a support session before any other check', async () => {
    const res = await call(handler, suffix, method, body, SUPPORT);
    expect(res.status).toBe(403);
    expect(m.assertNotDemoGrace).not.toHaveBeenCalled();
    expect(m.requireEsignSend).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('is refused when the plan, subscription or permission gate says no, and never reaches the service', async () => {
    m.requireEsignSend.mockRejectedValueOnce(new ForbiddenError('Your subscription is no longer active.'));
    const res = await call(handler, suffix, method, body);
    expect(res.status).toBe(403);
    expect(service).not.toHaveBeenCalled();
  });

  it('is refused during the demo grace window, before the member is even read', async () => {
    m.assertNotDemoGrace.mockRejectedValueOnce(new ForbiddenError('Demo expired'));
    const res = await call(handler, suffix, method, body);
    expect(res.status).toBe(403);
    expect(m.requireCommunityMembership).not.toHaveBeenCalled();
  });

  it('is refused for ids that are not positive whole numbers, and for a body with no community', async () => {
    expect((await call(handler, suffix, method, body, {}, { id: '0', signerId: '7' })).status).toBe(400);
    expect((await call(handler, suffix, method, body, {}, { id: '10', signerId: 'abc' })).status).toBe(400);
    expect((await call(handler, suffix, method, {}, {})).status).toBe(400);
    expect(service).not.toHaveBeenCalled();
  });
});

describe('fix a signer', () => {
  it('answers whether the new invitation went out, and passes the name, email and request id along', async () => {
    const res = await call(PATCH, '', 'PATCH', { communityId: 42, email: 'new@example.test' });
    expect((await res.json()).data).toEqual({ success: true, emailed: true });
    expect(m.correctSigner).toHaveBeenCalledWith(42, 'user-mgr', 10, 7, { name: undefined, email: 'new@example.test' }, 'req-1');
  });

  it('answers null when no email was due', async () => {
    m.correctSigner.mockResolvedValueOnce({ emailed: null });
    const res = await call(PATCH, '', 'PATCH', { communityId: 42, name: 'Priya' });
    expect((await res.json()).data).toEqual({ success: true, emailed: null });
  });

  it('refuses a change that changes nothing', async () => {
    expect((await call(PATCH, '', 'PATCH', { communityId: 42 })).status).toBe(400);
    expect(m.correctSigner).not.toHaveBeenCalled();
  });
});

describe('copy a link', () => {
  it('answers the link and nothing else', async () => {
    const res = await call(LINK, '/link', 'POST', { communityId: 42 });
    expect((await res.json()).data).toEqual({ url: 'https://app.test/sign/ext/slug' });
    expect(m.revealLink).toHaveBeenCalledWith(42, 'user-mgr', 10, 7, 'req-1');
  });

  it('answers no link when the reveal could not be recorded', async () => {
    m.revealLink.mockRejectedValueOnce(new Error('insert failed'));
    const res = await call(LINK, '/link', 'POST', { communityId: 42 });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(await res.json())).not.toContain('slug');
  });
});

describe('the emailed code', () => {
  it('resend: answers the masked address it went to', async () => {
    const res = await call(CODE, '/code', 'POST', { communityId: 42, action: 'resend' });
    expect((await res.json()).data).toEqual({ success: true, sentTo: 's•••@example.test' });
    expect(m.waiveCode).not.toHaveBeenCalled();
  });

  it('waive: lets them in with the reason, and answers sentTo null', async () => {
    const res = await call(CODE, '/code', 'POST', { communityId: 42, action: 'waive', reason: 'No email access' });
    expect((await res.json()).data).toEqual({ success: true, sentTo: null });
    expect(m.waiveCode).toHaveBeenCalledWith(42, 'user-mgr', 10, 7, true, 'No email access', 'req-1');
    expect(m.resendCode).not.toHaveBeenCalled();
  });

  it('require: takes the waiver back', async () => {
    await call(CODE, '/code', 'POST', { communityId: 42, action: 'require' });
    expect(m.waiveCode).toHaveBeenCalledWith(42, 'user-mgr', 10, 7, false, undefined, 'req-1');
  });

  it('refuses an action it does not know, and a reason over 1000 characters', async () => {
    expect((await call(CODE, '/code', 'POST', { communityId: 42, action: 'delete' })).status).toBe(400);
    expect((await call(CODE, '/code', 'POST', { communityId: 42, action: 'waive', reason: 'x'.repeat(1001) })).status).toBe(400);
    expect(m.waiveCode).not.toHaveBeenCalled();
  });
});

describe('send the invitation again', () => {
  it('answers success and passes the request id along', async () => {
    const res = await call(RESEND, '/resend', 'POST', { communityId: 42 });
    expect((await res.json()).data).toEqual({ success: true });
    expect(m.resendInvitation).toHaveBeenCalledWith(42, 'user-mgr', 10, 7, 'req-1');
  });
});
