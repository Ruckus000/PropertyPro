import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/admin/demos: an "internal testing demo" seeds one extra login per
 * role and stays open for a year; a prospect demo seeds only board + resident.
 */

type SeedUser = { email: string; fullName: string; role: string; designation?: string };
type SeedConfig = { trialEndsAt: Date; demoExpiresAt: Date; slug: string };

const requirePlatformAdmin = vi.fn();
const seedCommunity = vi.fn(async (config: SeedConfig, users: SeedUser[]) => ({
  communityId: 99,
  users: users.map((user, i) => ({ email: user.email, userId: `user-${i}`, role: user.role })),
}));
const insertDemo = vi.fn(async (..._args: unknown[]) => ({ data: { id: 7 }, error: null }));

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: (...args: unknown[]) => requirePlatformAdmin(...args),
}));
vi.mock('@propertypro/db/seed/seed-community', () => ({
  seedCommunity: (config: SeedConfig, users: SeedUser[]) => seedCommunity(config, users),
}));
vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: () => ({ from: () => ({ insert: async () => ({ error: null }) }) }),
}));
vi.mock('@/lib/db/demo-queries', () => ({
  insertDemo: (...args: unknown[]) => insertDemo(...args),
  sanitizeDemoRow: <T,>(row: T) => row,
}));
vi.mock('@/lib/server/demos', () => ({ getDemoListData: vi.fn() }));
vi.mock('@/lib/site-template/compile-template', () => ({ compileDemoTemplate: vi.fn() }));
const logAdminAction = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/audit/log-admin-action', () => ({
  logAdminAction: (...args: unknown[]) => logAdminAction(...args),
  AdminAuditLogError: class AdminAuditLogError extends Error {},
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

const BODY = {
  templateType: 'condo_718',
  prospectName: 'QA Towers',
  branding: {
    primaryColor: '#C2533A',
    secondaryColor: '#6B7280',
    accentColor: '#F7DCD2',
    fontHeading: 'Inter',
    fontBody: 'Inter',
  },
};

async function callPost(body: unknown) {
  const mod = await import('@/app/api/admin/demos/route');
  return mod.POST(
    new Request('http://localhost/api/admin/demos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as never,
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe('POST /api/admin/demos', () => {
  beforeEach(() => {
    process.env.DEMO_TOKEN_ENCRYPTION_KEY_HEX = 'a'.repeat(64);
    requirePlatformAdmin.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('seeds only the board and resident logins for a prospect demo, open for 21 days', async () => {
    const response = await callPost(BODY);

    expect(response.status).toBe(201);
    const [config, users] = seedCommunity.mock.calls[0]!;
    expect(users.map((u) => u.email.split('@')[0])).toEqual(['demo-resident', 'demo-board']);
    const days = (config.demoExpiresAt.getTime() - Date.now()) / DAY_MS;
    expect(Math.round(days)).toBe(21);
  });

  it('records a demo_created audit entry for the new demo and its community', async () => {
    requirePlatformAdmin.mockResolvedValue({ id: 'admin-1', email: 'a@x.test' });
    await callPost(BODY);

    expect(logAdminAction).toHaveBeenCalledTimes(1);
    expect(logAdminAction.mock.calls[0]![0]).toMatchObject({
      admin: { id: 'admin-1', email: 'a@x.test' },
      action: 'demo_created',
      resourceType: 'demo_instance',
      resourceId: 7,
      communityId: 99,
    });
  });

  it('adds one login per role for an internal testing demo, open for a year', async () => {
    const response = await callPost({ ...BODY, forTesting: true });

    expect(response.status).toBe(201);
    const [config, users] = seedCommunity.mock.calls[0]!;
    const byLocal = new Map(users.map((u) => [u.email.split('@')[0], u]));
    expect([...byLocal.keys()]).toEqual([
      'demo-resident',
      'demo-board',
      'demo-root-manager',
      'demo-property-manager',
      'demo-board-president',
      'demo-board-seat',
      'demo-renter',
    ]);
    expect(byLocal.get('demo-root-manager')).toMatchObject({ role: 'root_manager' });
    expect(byLocal.get('demo-board-president')).toMatchObject({ role: 'owner', designation: 'board_president' });
    expect(byLocal.get('demo-renter')).toMatchObject({ role: 'tenant' });
    // Every login carries this demo's slug.
    for (const user of users) {
      expect(user.email.endsWith(`@${config.slug}.getpropertypro.com`)).toBe(true);
    }
    const days = (config.demoExpiresAt.getTime() - Date.now()) / DAY_MS;
    expect(Math.round(days)).toBe(372);
  });

  it('gives an apartment testing demo no board seats', async () => {
    await callPost({ ...BODY, templateType: 'apartment', forTesting: true });

    const [, users] = seedCommunity.mock.calls[0]!;
    expect(users.map((u) => u.email.split('@')[0])).toEqual([
      'demo-resident',
      'demo-board',
      'demo-root-manager',
      'demo-property-manager',
      'demo-renter',
    ]);
  });
});
