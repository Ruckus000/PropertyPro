import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '@propertypro/shared/http';

const requireAgentKey = vi.hoisted(() => vi.fn());
const createDemo = vi.hoisted(() => vi.fn());
const retireDemo = vi.hoisted(() => vi.fn());
const findDemoTestPersonaUserIds = vi.hoisted(() => vi.fn());
const getDemoById = vi.hoisted(() => vi.fn());
const getDemoListData = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/agent-key', () => ({
  requireAgentKey,
  AGENT_AUDIT_METADATA: { via: 'agent_api' },
}));
vi.mock('@/lib/server/demo-lifecycle', () => ({ createDemo, retireDemo }));
vi.mock('@/lib/server/demos', () => ({ getDemoListData }));
vi.mock('@/lib/db/demo-queries', () => ({
  findDemoTestPersonaUserIds,
  getDemoById,
  sanitizeDemoRow: <T,>(row: T) => row,
}));

import { GET, POST } from '@/app/api/admin/agent/testing-demos/route';
import { DELETE } from '@/app/api/admin/agent/testing-demos/[id]/route';

const actor = { id: 'actor-1', email: 'agent@x.test', via: 'agent_api' as const };
const url = 'https://admin.example.com/api/admin/agent/testing-demos';
const post = (body: unknown) =>
  new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const del = (id: string) => DELETE(new NextRequest(`${url}/${id}`, { method: 'DELETE' }), ctx(id));

beforeEach(() => {
  requireAgentKey.mockResolvedValue(actor);
  createDemo.mockResolvedValue({
    status: 201,
    body: { data: { demoId: 7, slug: 'demo-qa-hoa-abc123' } },
  });
  retireDemo.mockResolvedValue({ status: 200, body: { success: true } });
  process.env.WEB_APP_ORIGIN = 'https://app.example.com';
});

afterEach(() => {
  vi.clearAllMocks();
  delete process.env.WEB_APP_ORIGIN;
});

describe('agent testing-demos: key gate', () => {
  it.each([
    ['GET', () => GET(new NextRequest(url))],
    ['POST', () => POST(post({ templateType: 'hoa_720', name: 'x' }))],
    ['DELETE', () => del('7')],
  ])('%s answers 401 and does nothing when the key is refused', async (_m, call) => {
    requireAgentKey.mockRejectedValue(new UnauthorizedError('nope'));
    const res = await call();
    expect(res.status).toBe(401);
    expect(createDemo).not.toHaveBeenCalled();
    expect(retireDemo).not.toHaveBeenCalled();
  });
});

describe('POST testing-demos', () => {
  it('creates a testing demo with default branding and the agent audit marker', async () => {
    const res = await POST(post({ templateType: 'hoa_720', name: 'QA HOA' }));

    expect(res.status).toBe(201);
    expect(createDemo).toHaveBeenCalledWith(
      actor,
      {
        templateType: 'hoa_720',
        prospectName: 'QA HOA',
        forTesting: true,
        branding: {
          primaryColor: '#C2533A',
          secondaryColor: '#6B7280',
          accentColor: '#F7DCD2',
          fontHeading: 'Inter',
          fontBody: 'Inter',
        },
      },
      { via: 'agent_api' },
    );
    const { data } = await res.json();
    expect(data.slug).toBe('demo-qa-hoa-abc123');
    expect(data.link).toBe('https://app.example.com/demo/demo-qa-hoa-abc123');
    expect(data.roles.length).toBeGreaterThan(0);
    expect(data.roles.every((r: unknown) => typeof r === 'string')).toBe(true);
  });

  it('gives a null link when WEB_APP_ORIGIN is unset', async () => {
    delete process.env.WEB_APP_ORIGIN;
    const res = await POST(post({ templateType: 'hoa_720', name: 'QA HOA' }));
    expect((await res.json()).data.link).toBeNull();
  });

  it('rejects a bad body with 400 before creating anything', async () => {
    const res = await POST(post({ templateType: 'castle', name: '' }));
    expect(res.status).toBe(400);
    expect(createDemo).not.toHaveBeenCalled();
  });

  it('passes a createDemo failure through unchanged', async () => {
    createDemo.mockResolvedValue({ status: 500, body: { error: { code: 'SEED_ERROR' } } });
    const res = await POST(post({ templateType: 'hoa_720', name: 'QA HOA' }));
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe('SEED_ERROR');
  });
});

describe('GET testing-demos', () => {
  it('lists only demos that have test logins', async () => {
    getDemoListData.mockResolvedValue([
      { id: 1, slug: 'prospect', prospect_name: 'P', template_type: 'condo_718' },
      { id: 2, slug: 'testing', prospect_name: 'T', template_type: 'hoa_720' },
    ]);
    findDemoTestPersonaUserIds.mockImplementation(async (slug: string) => ({
      data: slug === 'testing' ? ['u1'] : [],
      error: null,
    }));

    const res = await GET(new NextRequest(url));
    const { data } = await res.json();
    expect(data.map((d: { id: number }) => d.id)).toEqual([2]);
    expect(data[0].link).toBe('https://app.example.com/demo/testing');
  });
});

describe('DELETE testing-demos/[id]', () => {
  it('refuses a demo with no test logins with 409 NOT_A_TESTING_DEMO and never retires it', async () => {
    getDemoById.mockResolvedValue({ data: { id: 7, slug: 'prospect' }, error: null });
    findDemoTestPersonaUserIds.mockResolvedValue({ data: [], error: null });

    const res = await del('7');
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('NOT_A_TESTING_DEMO');
    expect(retireDemo).not.toHaveBeenCalled();
  });

  it('retires a testing demo with the agent audit marker', async () => {
    getDemoById.mockResolvedValue({ data: { id: 7, slug: 'testing' }, error: null });
    findDemoTestPersonaUserIds.mockResolvedValue({ data: ['u1'], error: null });

    const res = await del('7');
    expect(res.status).toBe(200);
    expect(retireDemo).toHaveBeenCalledWith(actor, 7, { via: 'agent_api' });
  });

  it('answers 404 for an unknown demo', async () => {
    getDemoById.mockResolvedValue({ data: null, error: null });
    const res = await del('7');
    expect(res.status).toBe(404);
    expect(retireDemo).not.toHaveBeenCalled();
  });

  it('answers 400 for a bad id', async () => {
    const res = await del('abc');
    expect(res.status).toBe(400);
    expect(retireDemo).not.toHaveBeenCalled();
  });
});
