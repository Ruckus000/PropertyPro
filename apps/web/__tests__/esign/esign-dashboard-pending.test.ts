/**
 * What the dashboard hands its "Documents to sign" card: the title, whether
 * the viewer can sign yet and who they wait for, and a signing link only when
 * they can use one. A support session acting as the viewer never gets a link.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  listMyPendingSigners: vi.fn(),
}));

vi.mock('@propertypro/db', () => ({ createScopedClient: () => ({}) }));
vi.mock('@/lib/services/esign-service', () => ({ listMyPendingSigners: m.listMyPendingSigners }));
vi.mock('@/lib/violations/common', () => ({
  getViolationReadUnitIds: vi.fn(async () => []),
  residentVisibleViolationsWhere: vi.fn(() => undefined),
}));
vi.mock('@/lib/dashboard/dashboard-queries', () => ({
  getDashboardOpenMaintenanceCount: vi.fn(async () => 0),
  getDashboardUserLookup: vi.fn(async () => ({ email: 'me@test.com', fullName: 'Marisol Reyes' })),
  getDashboardViolationSummary: vi.fn(async () => null),
  listDashboardAnnouncements: vi.fn(async () => []),
  listDashboardMeetings: vi.fn(async () => []),
}));

import { loadDashboardData } from '../../src/lib/dashboard/load-dashboard-data';

const MEMBERSHIP = {
  communityName: 'Sunset Condos',
  communityType: 'condo_718',
  timezone: 'America/New_York',
} as never;

const PENDING = {
  signerId: 7,
  signerStatus: 'pending',
  submissionId: 10,
  submissionExternalId: 'ext-10',
  messageSubject: 'Proxy form',
  title: 'Proxy form',
  templateType: 'proxy',
  expiresAt: new Date('2030-01-05T00:00:00Z'),
  createdAt: new Date('2029-12-01T00:00:00Z'),
  slug: 'slug-7',
  canSign: true,
  waitingFor: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.listMyPendingSigners.mockResolvedValue([PENDING]);
});

describe('loadDashboardData: documents to sign', () => {
  it('answers the title, turn and link, as strings, without the fields the card no longer reads', async () => {
    const data = await loadDashboardData(1, 'user-1', MEMBERSHIP);
    expect(data.pendingSigners).toEqual([
      {
        signerId: 7,
        title: 'Proxy form',
        expiresAt: '2030-01-05T00:00:00.000Z',
        submissionExternalId: 'ext-10',
        slug: 'slug-7',
        canSign: true,
        waitingFor: null,
        createdAt: '2029-12-01T00:00:00.000Z',
      },
    ]);
  });

  it('carries who the viewer is waiting for, with no link', async () => {
    m.listMyPendingSigners.mockResolvedValue([{ ...PENDING, canSign: false, waitingFor: 'Priya Raman', slug: null }]);
    const [item] = (await loadDashboardData(1, 'user-1', MEMBERSHIP)).pendingSigners;
    expect(item).toMatchObject({ canSign: false, waitingFor: 'Priya Raman', slug: null });
  });

  it('asks the service for no link under a support session, and for one otherwise', async () => {
    await loadDashboardData(1, 'user-1', MEMBERSHIP, { support: true });
    expect(m.listMyPendingSigners).toHaveBeenLastCalledWith(1, 'user-1', 'me@test.com', { support: true });
    await loadDashboardData(1, 'user-1', MEMBERSHIP);
    expect(m.listMyPendingSigners).toHaveBeenLastCalledWith(1, 'user-1', 'me@test.com', { support: false });
  });
});
