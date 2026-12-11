import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/admin/demos/[id]/convert refuses an internal testing demo. Its test
 * root manager holds the community's one root seat, so after payment
 * ensureFoundingUser would create no root for the customer and conversion
 * would ban the only one.
 */

const requirePlatformAdmin = vi.fn();
const findDemoTestPersonaUserIds = vi.fn();
const checkoutCreate = vi.fn();

const DEMO_ROW = {
  id: 7,
  seeded_community_id: 99,
  communities: {
    id: 99,
    name: 'QA Towers',
    community_type: 'condo_718',
    is_demo: true,
    demo_expires_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
  },
};

// Answers every chain the route builds; each terminal resolves to its table's row.
function chain(table: string) {
  const result =
    table === 'demo_instances'
      ? { data: [DEMO_ROW], error: null }
      : table === 'stripe_prices'
        ? { data: { stripe_price_id: 'price_1' }, error: null }
        : { data: null, error: null };
  const node: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'is', 'limit', 'insert']) {
    node[method] = () => node;
  }
  node.single = async () => result;
  node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return node;
}

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: (...args: unknown[]) => requirePlatformAdmin(...args),
}));
vi.mock('@/lib/db/demo-queries', () => ({
  findDemoTestPersonaUserIds: (...args: unknown[]) => findDemoTestPersonaUserIds(...args),
}));
vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: () => ({ from: (table: string) => chain(table) }),
}));
vi.mock('@/lib/stripe', () => ({
  getStripeClient: () => ({ checkout: { sessions: { create: (...args: unknown[]) => checkoutCreate(...args) } } }),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

async function callConvert() {
  const mod = await import('@/app/api/admin/demos/[id]/convert/route');
  return mod.POST(
    new Request('http://localhost/api/admin/demos/demo-qa-abc123/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: 'essentials', customerEmail: 'c@example.com', customerName: 'Customer' }),
    }) as never,
    { params: Promise.resolve({ id: 'demo-qa-abc123' }) },
  );
}

describe('POST /api/admin/demos/[id]/convert', () => {
  beforeEach(() => {
    requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' });
    checkoutCreate.mockResolvedValue({ id: 'cs_1', url: 'https://checkout.stripe.test/s' });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('refuses an internal testing demo before any checkout exists', async () => {
    findDemoTestPersonaUserIds.mockResolvedValue({ data: ['root-1'], error: null });

    const response = await callConvert();

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe('An internal testing demo cannot be converted');
    expect(findDemoTestPersonaUserIds).toHaveBeenCalledWith('demo-qa-abc123');
    expect(checkoutCreate).not.toHaveBeenCalled();
  });

  it('refuses rather than guesses when the test-login lookup fails', async () => {
    findDemoTestPersonaUserIds.mockResolvedValue({ data: [], error: { message: 'timeout' } });

    const response = await callConvert();

    expect(response.status).toBe(500);
    expect(checkoutCreate).not.toHaveBeenCalled();
  });

  it('still opens checkout for a prospect demo (control)', async () => {
    findDemoTestPersonaUserIds.mockResolvedValue({ data: [], error: null });

    const response = await callConvert();

    expect(checkoutCreate).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
  });
});
