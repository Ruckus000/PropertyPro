/**
 * `createDemo` / `retireDemo` audit rows, at the action level.
 *
 * The agent routes' tests mock these two functions, and the console routes pass
 * no `audit`, so this file is the only place that proves an agent-created or
 * agent-retired demo is recorded as `via: 'agent_api'`. It runs the REAL
 * `logAdminAction` against a stubbed `platform_admin_audit_log` insert and reads
 * the row that would have been written.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type SeedUser = { email: string; fullName: string; role: string };

const h = vi.hoisted(() => ({
  auditRows: [] as Array<Record<string, unknown>>,
  auditInsertError: null as { message: string } | null,
  updateUserById: vi.fn(async (..._args: unknown[]) => ({ data: {}, error: null })),
  getDemoByIdWithConversionState: vi.fn(),
  softDeleteDemo: vi.fn(async (..._args: unknown[]) => ({ error: null })),
  findDemoTestPersonaUserIds: vi.fn(async (..._args: unknown[]) => ({ data: [], error: null })),
  insertDemo: vi.fn(async (..._args: unknown[]) => ({ data: { id: 7 }, error: null })),
  captureException: vi.fn(),
}));

vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        if (table !== 'platform_admin_audit_log') return { error: null };
        if (h.auditInsertError) return { error: h.auditInsertError };
        h.auditRows.push(row);
        return { error: null };
      },
    }),
    auth: { admin: { updateUserById: h.updateUserById } },
  }),
}));
vi.mock('@propertypro/db/seed/seed-community', () => ({
  seedCommunity: async (_config: unknown, users: SeedUser[]) => ({
    communityId: 99,
    users: users.map((user, i) => ({ email: user.email, userId: `user-${i}`, role: user.role })),
  }),
}));
vi.mock('@/lib/db/demo-queries', () => ({
  findDemoTestPersonaUserIds: h.findDemoTestPersonaUserIds,
  getDemoByIdWithConversionState: h.getDemoByIdWithConversionState,
  insertDemo: h.insertDemo,
  softDeleteDemo: h.softDeleteDemo,
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: h.captureException,
  captureMessage: vi.fn(),
}));

import { createDemo, retireDemo } from '@/lib/server/demo-lifecycle';

const actor = { id: 'actor-1', email: 'agent@x.test' };
const INPUT = {
  templateType: 'condo_718' as const,
  prospectName: 'QA Towers',
  forTesting: true,
  branding: {
    primaryColor: '#C2533A',
    secondaryColor: '#6B7280',
    accentColor: '#F7DCD2',
    fontHeading: 'Inter',
    fontBody: 'Inter',
  },
};

beforeEach(() => {
  process.env.DEMO_TOKEN_ENCRYPTION_KEY_HEX = 'a'.repeat(64);
  h.auditRows.length = 0;
  h.auditInsertError = null;
  h.getDemoByIdWithConversionState.mockResolvedValue({
    data: {
      id: 7,
      slug: 'demo-qa-towers-abc123',
      seeded_community_id: 99,
      demo_resident_user_id: 'resident-uuid',
      demo_board_user_id: 'board-uuid',
      is_converted: false,
    },
    error: null,
  });
});

afterEach(() => {
  vi.clearAllMocks();
  delete process.env.DEMO_TOKEN_ENCRYPTION_KEY_HEX;
});

describe('demo lifecycle: agent audit marker', () => {
  it('createDemo with { via: agent_api } writes it into the demo_created metadata', async () => {
    const result = await createDemo(actor, INPUT, { via: 'agent_api' });

    expect(result.status).toBe(201);
    expect(h.auditRows).toHaveLength(1);
    expect(h.auditRows[0]).toMatchObject({
      action: 'demo_created',
      admin_user_id: 'actor-1',
      metadata: { via: 'agent_api' },
    });
  });

  it('retireDemo with { via: agent_api } writes it into the demo_deleted metadata', async () => {
    const result = await retireDemo(actor, 7, { via: 'agent_api' });

    expect(result.status).toBe(200);
    expect(h.auditRows).toHaveLength(1);
    expect(h.auditRows[0]).toMatchObject({
      action: 'demo_deleted',
      admin_user_id: 'actor-1',
      metadata: expect.objectContaining({ via: 'agent_api', soft_deleted: true }),
    });
  });

  it('without audit, neither entry carries a via key (the console path)', async () => {
    await createDemo(actor, INPUT);
    await retireDemo(actor, 7);

    expect(h.auditRows).toHaveLength(2);
    for (const row of h.auditRows) {
      expect(row.metadata).not.toHaveProperty('via');
    }
  });
});

describe('createDemo: a failed demo_created audit write after seeding', () => {
  it('still answers 201, so no caller retries into a second year-long demo, and reports to Sentry', async () => {
    h.auditInsertError = { message: 'relation "platform_admin_audit_log" does not exist' };

    const result = await createDemo(actor, INPUT, { via: 'agent_api' });

    expect(result.status).toBe(201);
    expect(h.insertDemo).toHaveBeenCalledTimes(1);
    const auditCapture = h.captureException.mock.calls.find(
      ([err]) => err instanceof Error && err.name === 'AdminAuditLogError',
    );
    expect(auditCapture).toBeDefined();
    expect(auditCapture![1]).toMatchObject({
      level: 'warning',
      tags: { audit_action: 'demo_created' },
      extra: { admin_user_id: 'actor-1', resource_id: '7', community_id: 99 },
    });
  });
});
