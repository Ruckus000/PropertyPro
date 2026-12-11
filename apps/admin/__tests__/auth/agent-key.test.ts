import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({
  captureMessage: (...args: unknown[]) => captureMessage(...args),
}));

const single = vi.fn();
const getUserById = vi.fn();
vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
    auth: { admin: { getUserById: (...args: unknown[]) => getUserById(...args) } },
  }),
}));

import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';

const KEY = 'k'.repeat(64);
const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
const ACTOR_ID = '11111111-1111-1111-1111-111111111111';

function req(authorization?: string) {
  const headers = new Headers();
  if (authorization !== undefined) headers.set('authorization', authorization);
  return new Request('https://admin.example.com/api/admin/agent/clients', { headers });
}

async function rejection(r: Request) {
  try {
    await requireAgentKey(r);
  } catch (e) {
    return e as { statusCode?: number; status?: number; code?: string };
  }
  throw new Error('expected requireAgentKey to refuse');
}

const statusOf = (e: { statusCode?: number; status?: number }) => e.statusCode ?? e.status;

describe('requireAgentKey', () => {
  beforeEach(() => {
    vi.stubEnv('AGENT_API_KEY_SHA256', sha256hex(KEY));
    vi.stubEnv('AGENT_API_ACTOR_USER_ID', ACTOR_ID);
    single.mockResolvedValue({ data: { role: 'super_admin' }, error: null });
    getUserById.mockResolvedValue({ data: { user: { email: 'owner@example.com' } }, error: null });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('refuses with 503 AGENT_API_DISABLED when AGENT_API_KEY_SHA256 is unset', async () => {
    vi.stubEnv('AGENT_API_KEY_SHA256', '');
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(503);
    expect(e.code).toBe('AGENT_API_DISABLED');
  });

  it('refuses with 503 AGENT_API_DISABLED when AGENT_API_ACTOR_USER_ID is unset', async () => {
    vi.stubEnv('AGENT_API_ACTOR_USER_ID', '');
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(503);
    expect(e.code).toBe('AGENT_API_DISABLED');
  });

  it.each([
    ['missing header', undefined],
    ['empty after Bearer', 'Bearer '],
    ['not Bearer', `Basic ${KEY}`],
    ['the hash itself', `Bearer ${sha256hex(KEY)}`],
  ])('refuses with 401 when the header is %s', async (_name, header) => {
    const e = await rejection(req(header));
    expect(statusOf(e)).toBe(401);
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0]![0]).toBe('[agent-api] rejected key');
    expect(JSON.stringify(captureMessage.mock.calls)).not.toContain(sha256hex(KEY));
    expect(JSON.stringify(captureMessage.mock.calls)).not.toContain(KEY);
  });

  it('refuses with 403 when the actor has no platform_admin_users row', async () => {
    single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(403);
  });

  it('returns the actor for the right key', async () => {
    await expect(requireAgentKey(req(`Bearer ${KEY}`))).resolves.toEqual({
      id: ACTOR_ID,
      email: 'owner@example.com',
      role: 'super_admin',
      via: 'agent_api',
    });
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('exposes the audit metadata marker', () => {
    expect(AGENT_AUDIT_METADATA).toEqual({ via: 'agent_api' });
  });
});
