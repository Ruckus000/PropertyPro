/**
 * How an admin reaches an E-Sign page once the plan may have lost E-Sign.
 * Only a community that still has requests out, on a subscription that has not
 * lapsed, gets to read them; everyone else goes through the gate.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { featuresMock, hasAnyMock } = vi.hoisted(() => ({
  featuresMock: vi.fn(),
  hasAnyMock: vi.fn(),
}));

vi.mock('@/lib/middleware/plan-guard', () => ({ getEffectiveFeaturesForPage: featuresMock }));
vi.mock('@/lib/services/esign-service', () => ({ hasAnyEsignRequest: hasAnyMock }));

import { resolveEsignPlanAccess } from '@/lib/esign/plan-access';

const membership = {
  communityType: 'condo_718' as const,
  role: 'property_manager' as const,
  subscriptionStatus: 'active' as const,
  subscriptionCanceledAt: null,
  freeAccessExpiresAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  featuresMock.mockResolvedValue({ hasEsign: false });
  hasAnyMock.mockResolvedValue(true);
});

describe('resolveEsignPlanAccess', () => {
  it('is full while the plan has E-Sign, and asks nothing else', async () => {
    featuresMock.mockResolvedValue({ hasEsign: true });
    expect(await resolveEsignPlanAccess(membership, 3)).toBe('full');
    expect(hasAnyMock).not.toHaveBeenCalled();
  });

  it('is read-only when the plan lost E-Sign but requests are out', async () => {
    expect(await resolveEsignPlanAccess(membership, 3)).toBe('read');
    expect(hasAnyMock).toHaveBeenCalledWith(3);
  });

  it('goes through the gate when the community never sent a request', async () => {
    hasAnyMock.mockResolvedValue(false);
    expect(await resolveEsignPlanAccess(membership, 3)).toBe('gate');
  });

  it('goes through the gate on a lapsed subscription, which locks admin reads', async () => {
    const lapsed = {
      ...membership,
      subscriptionStatus: 'canceled' as const,
      subscriptionCanceledAt: new Date('2020-01-01T00:00:00Z'),
    };
    expect(await resolveEsignPlanAccess(lapsed, 3)).toBe('gate');
    expect(hasAnyMock).not.toHaveBeenCalled();
  });

  it('goes through the gate for someone who is not an admin', async () => {
    expect(await resolveEsignPlanAccess({ ...membership, role: 'resident' as never }, 3)).toBe('gate');
    expect(hasAnyMock).not.toHaveBeenCalled();
  });
});
