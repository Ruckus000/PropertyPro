import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '@propertypro/shared/http';

const requireAgentKey = vi.hoisted(() => vi.fn());
const getClientsData = vi.hoisted(() => vi.fn());
const getHealthReport = vi.hoisted(() => vi.fn());
const getInboxThreads = vi.hoisted(() => vi.fn());
const getThreadDetail = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/agent-key', () => ({ requireAgentKey }));
vi.mock('@/lib/server/clients', () => ({ getClientsData }));
vi.mock('@/lib/server/health', () => ({ getHealthReport }));
vi.mock('@/lib/server/inbox', () => ({ getInboxThreads, getThreadDetail }));

import { GET as getClients } from '@/app/api/admin/agent/clients/route';
import { GET as getHealth } from '@/app/api/admin/agent/health/route';
import { GET as getInbox } from '@/app/api/admin/agent/inbox/route';
import { GET as getThread } from '@/app/api/admin/agent/inbox/[threadId]/route';

const req = (path: string) => new NextRequest(`https://admin.example.com${path}`);
const threadCtx = (threadId: string) => ({ params: Promise.resolve({ threadId }) });

const clientsData = {
  clients: [
    { id: 1, slug: 'alpha', name: 'Alpha' },
    { id: 2, slug: 'beta', name: 'Beta' },
  ],
  disputes: [],
  counts: { all: 2 },
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAgentKey.mockResolvedValue({ via: 'agent_api' });
  getClientsData.mockResolvedValue(clientsData);
  getHealthReport.mockResolvedValue({ services: [] });
  getInboxThreads.mockResolvedValue({ threads: [], stats: {} });
  getThreadDetail.mockResolvedValue({ thread: { id: 7 }, messages: [] });
});

describe('agent read routes: key gate', () => {
  const cases: Array<[string, () => Promise<Response>, ReturnType<typeof vi.fn>]> = [
    ['clients', () => getClients(req('/api/admin/agent/clients')), getClientsData],
    ['health', () => getHealth(req('/api/admin/agent/health')), getHealthReport],
    ['inbox', () => getInbox(req('/api/admin/agent/inbox')), getInboxThreads],
    ['inbox/[threadId]', () => getThread(req('/api/admin/agent/inbox/7'), threadCtx('7')), getThreadDetail],
  ];
  it.each(cases)('%s answers 401 and never loads when the key is refused', async (_n, call, loader) => {
    requireAgentKey.mockRejectedValue(new UnauthorizedError('nope'));
    const res = await call();
    expect(res.status).toBe(401);
    expect(loader).not.toHaveBeenCalled();
  });
});

describe('agent read routes: success', () => {
  it('clients returns the whole portfolio', async () => {
    const res = await getClients(req('/api/admin/agent/clients'));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(clientsData);
  });

  it('clients?slug= filters to one row', async () => {
    const res = await getClients(req('/api/admin/agent/clients?slug=beta'));
    const body = await res.json();
    expect(body.data.clients).toEqual([{ id: 2, slug: 'beta', name: 'Beta' }]);
  });

  it('clients?id= filters to one row', async () => {
    const res = await getClients(req('/api/admin/agent/clients?id=1'));
    expect((await res.json()).data.clients).toEqual([{ id: 1, slug: 'alpha', name: 'Alpha' }]);
  });

  it('clients?slug=missing is 404', async () => {
    const res = await getClients(req('/api/admin/agent/clients?slug=missing'));
    expect(res.status).toBe(404);
  });

  it('health returns the report', async () => {
    const res = await getHealth(req('/api/admin/agent/health'));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ services: [] });
  });

  it('health probes the admin app at ADMIN_APP_ORIGIN', async () => {
    vi.stubEnv('ADMIN_APP_ORIGIN', 'https://admin.example.com');
    try {
      await getHealth(req('/api/admin/agent/health'));
      expect(getHealthReport).toHaveBeenCalledWith({ adminOrigin: 'https://admin.example.com' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('inbox passes the mailbox and status filters through', async () => {
    const res = await getInbox(req('/api/admin/agent/inbox?mailbox=support&status=open'));
    expect(res.status).toBe(200);
    expect(getInboxThreads).toHaveBeenCalledWith({ mailbox: 'support', status: 'open' });
    expect((await res.json()).data).toEqual({ threads: [], stats: {} });
  });

  it('inbox/7 returns the thread detail', async () => {
    const res = await getThread(req('/api/admin/agent/inbox/7'), threadCtx('7'));
    expect(res.status).toBe(200);
    expect(getThreadDetail).toHaveBeenCalledWith(7);
    expect((await res.json()).data).toEqual({ thread: { id: 7 }, messages: [] });
  });

  it('inbox/abc is 400', async () => {
    const res = await getThread(req('/api/admin/agent/inbox/abc'), threadCtx('abc'));
    expect(res.status).toBe(400);
    expect(getThreadDetail).not.toHaveBeenCalled();
  });

  it('inbox/99 for a missing thread is 404', async () => {
    getThreadDetail.mockResolvedValue(null);
    const res = await getThread(req('/api/admin/agent/inbox/99'), threadCtx('99'));
    expect(res.status).toBe(404);
  });
});
