import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({
  captureMessage: (...args: unknown[]) => captureMessage(...args),
}));

const single = vi.fn();
const getUserById = vi.fn();
/** Every `.eq(column, value)` the role lookup made, so the key is provably the actor's id. */
const eqCalls: Array<[string, unknown]> = [];
vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (column: string, value: unknown) => {
          eqCalls.push([column, value]);
          return { single };
        },
      }),
    }),
    auth: { admin: { getUserById: (...args: unknown[]) => getUserById(...args) } },
  }),
}));

import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';

const KEY = '0123456789abcdef'.repeat(4);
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

/**
 * The Sentry report is throttled per server instance (module state), so each
 * test starts more than a minute after the last one on a fake clock.
 */
let clock = Date.parse('2026-12-11T12:00:00Z');

describe('requireAgentKey', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clock += 10 * 60_000;
    vi.setSystemTime(clock);
    eqCalls.length = 0;
    vi.stubEnv('AGENT_API_KEY_SHA256', sha256hex(KEY));
    vi.stubEnv('AGENT_API_ACTOR_USER_ID', ACTOR_ID);
    single.mockResolvedValue({ data: { role: 'super_admin' }, error: null });
    getUserById.mockResolvedValue({ data: { user: { email: 'owner@example.com' } }, error: null });
  });
  afterEach(() => {
    vi.useRealTimers();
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

  it.each([
    ['the README placeholder', '<key>'],
    ['a short guessable word', 'test'],
    ['63 hex characters', KEY.slice(1)],
    ['65 hex characters', `${KEY}0`],
    ['uppercase hex', KEY.toUpperCase()],
  ])(
    'refuses %s with 401 even when its SHA-256 is the configured hash',
    async (_name, token) => {
      vi.stubEnv('AGENT_API_KEY_SHA256', sha256hex(token));
      const e = await rejection(req(`Bearer ${token}`));
      expect(statusOf(e)).toBe(401);
      expect(single).not.toHaveBeenCalled();
    },
  );

  it('refuses with 403 when the actor has no platform_admin_users row', async () => {
    single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(403);
  });

  it('looks the role up by AGENT_API_ACTOR_USER_ID and nothing else', async () => {
    await requireAgentKey(req(`Bearer ${KEY}`));
    expect(eqCalls).toEqual([['user_id', ACTOR_ID]]);
    expect(getUserById).toHaveBeenCalledWith(ACTOR_ID);
  });

  it('refuses with 403 when the actor has no auth user (deleted account)', async () => {
    getUserById.mockResolvedValue({ data: { user: null }, error: { message: 'User not found' } });
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(403);
  });

  it('refuses with 403 when the actor is banned until a future time', async () => {
    getUserById.mockResolvedValue({
      data: {
        user: {
          email: 'owner@example.com',
          banned_until: new Date(clock + 60 * 60_000).toISOString(),
        },
      },
      error: null,
    });
    const e = await rejection(req(`Bearer ${KEY}`));
    expect(statusOf(e)).toBe(403);
  });

  it('accepts an actor whose ban has already expired', async () => {
    getUserById.mockResolvedValue({
      data: {
        user: { email: 'owner@example.com', banned_until: new Date(clock - 1000).toISOString() },
      },
      error: null,
    });
    await expect(requireAgentKey(req(`Bearer ${KEY}`))).resolves.toMatchObject({ id: ACTOR_ID });
  });

  it('reports rejected keys to Sentry at most once a minute; every request is still a 401', async () => {
    for (let i = 0; i < 3; i += 1) {
      expect(statusOf(await rejection(req('Bearer nope')))).toBe(401);
    }
    expect(captureMessage).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(59_999);
    expect(statusOf(await rejection(req('Bearer nope')))).toBe(401);
    expect(captureMessage).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(statusOf(await rejection(req('Bearer nope')))).toBe(401);
    expect(captureMessage).toHaveBeenCalledTimes(2);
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
