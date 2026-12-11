import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '@propertypro/shared/http';

const requireAgentKey = vi.hoisted(() => vi.fn());
const sendInboxReply = vi.hoisted(() => vi.fn());
const setThreadStatus = vi.hoisted(() => vi.fn());
const addThreadNote = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/agent-key', () => ({
  requireAgentKey,
  AGENT_AUDIT_METADATA: { via: 'agent_api' },
}));
vi.mock('@/lib/server/inbox-actions', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/inbox-actions')>(
    '@/lib/server/inbox-actions',
  );
  return { ...actual, sendInboxReply, setThreadStatus, addThreadNote };
});

import { POST as reply } from '@/app/api/admin/agent/inbox/[threadId]/reply/route';
import { PATCH as status } from '@/app/api/admin/agent/inbox/[threadId]/status/route';
import { POST as note } from '@/app/api/admin/agent/inbox/[threadId]/notes/route';

const actor = { id: 'actor-1', email: 'agent@x.test', via: 'agent_api' as const };
const url = 'https://admin.example.com/api/admin/agent/inbox/42';
const req = (method: string, path: string, body: unknown) =>
  new NextRequest(`${url}/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const ctx = (threadId = '42') => ({ params: Promise.resolve({ threadId }) });

beforeEach(() => {
  requireAgentKey.mockResolvedValue(actor);
  sendInboxReply.mockResolvedValue({ status: 200, body: { ok: true, delivered: true } });
  setThreadStatus.mockResolvedValue({ status: 200, body: { ok: true, status: 'closed' } });
  addThreadNote.mockResolvedValue({ status: 200, body: { ok: true } });
});
afterEach(() => vi.clearAllMocks());

describe('agent inbox writes: key gate', () => {
  it.each([
    ['reply', () => reply(req('POST', 'reply', { body: 'hi' }), ctx())],
    ['status', () => status(req('PATCH', 'status', { status: 'closed' }), ctx())],
    ['notes', () => note(req('POST', 'notes', { body: 'hi' }), ctx())],
  ])('%s answers 401 and does nothing without a key', async (_n, call) => {
    requireAgentKey.mockRejectedValue(new UnauthorizedError('nope'));
    const res = await call();
    expect(res.status).toBe(401);
    expect(sendInboxReply).not.toHaveBeenCalled();
    expect(setThreadStatus).not.toHaveBeenCalled();
    expect(addThreadNote).not.toHaveBeenCalled();
  });
});

describe('agent inbox writes', () => {
  it('reply calls the action with the actor and the agent audit marker', async () => {
    const res = await reply(req('POST', 'reply', { body: '  Thanks  ' }), ctx());
    expect(res.status).toBe(200);
    expect(sendInboxReply).toHaveBeenCalledWith(actor, 42, 'Thanks', { via: 'agent_api' });
  });

  it('reply to a missing thread is 404', async () => {
    sendInboxReply.mockResolvedValue({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'Thread not found' } },
    });
    const res = await reply(req('POST', 'reply', { body: 'hi' }), ctx());
    expect(res.status).toBe(404);
  });

  it('reply with an empty body is 400', async () => {
    const res = await reply(req('POST', 'reply', { body: '   ' }), ctx());
    expect(res.status).toBe(400);
    expect(sendInboxReply).not.toHaveBeenCalled();
  });

  it('status calls the action with the actor and the agent audit marker', async () => {
    const res = await status(req('PATCH', 'status', { status: 'closed' }), ctx());
    expect(res.status).toBe(200);
    expect(setThreadStatus).toHaveBeenCalledWith(actor, 42, 'closed', { via: 'agent_api' });
  });

  it('status outside the vocabulary is 400', async () => {
    const res = await status(req('PATCH', 'status', { status: 'bogus' }), ctx());
    expect(res.status).toBe(400);
    expect(setThreadStatus).not.toHaveBeenCalled();
  });

  it('note calls the action with the actor and the agent audit marker', async () => {
    const res = await note(req('POST', 'notes', { body: 'call back' }), ctx());
    expect(res.status).toBe(200);
    expect(addThreadNote).toHaveBeenCalledWith(actor, 42, 'call back', { via: 'agent_api' });
  });

  it('a bad thread id is 400', async () => {
    const res = await note(req('POST', 'notes', { body: 'x' }), ctx('abc'));
    expect(res.status).toBe(400);
  });
});
