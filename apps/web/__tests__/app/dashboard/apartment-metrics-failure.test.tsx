/**
 * When the metrics read throws, the error boundary's words render INSIDE the
 * page frame, and the page <h1> is still there, so the person knows where they are.
 */
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireAuthMock, requireMembershipMock, metricsMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  requireMembershipMock: vi.fn(),
  metricsMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  usePathname: () => '/dashboard/apartment',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('@/lib/request/page-auth-context', () => ({ requirePageAuthenticatedUserId: requireAuthMock }));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: requireMembershipMock,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: () => ({ communityId: 42 }),
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/queries/apartment-metrics', () => ({ loadApartmentMetrics: metricsMock }));
vi.mock('@/lib/services/esign-service', () => ({ listMyPendingForActor: vi.fn(async () => []) }));
vi.mock('@/lib/services/esign/log', () => ({ logFailure: vi.fn() }));
vi.mock('@/lib/dashboard/load-website-live-card', () => ({ loadWebsiteLiveCard: vi.fn(async () => null) }));
vi.mock('@/components/shared/page-header-help-button', () => ({
  PageHeaderHelpButton: () => null,
  useHelpButtonAvailable: () => false,
}));
// The panels are where the metrics are awaited; a throw there is what Next hands to the boundary.
vi.mock('@/components/dashboard/apartment-dashboard-panels', () => ({
  ApartmentDashboardPanels: function ApartmentDashboardPanels(): ReactNode {
    throw new Error('metrics read failed');
  },
}));

import ApartmentDashboardPage from '@/app/(authenticated)/dashboard/apartment/page';

describe('apartment dashboard: a failed metrics read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    requireAuthMock.mockResolvedValue('user-1');
    requireMembershipMock.mockResolvedValue({
      role: 'root_manager',
      isUnitOwner: false,
      isAdmin: true,
      communityType: 'apartment',
      subscriptionPlan: 'operations_plus',
    });
    metricsMock.mockRejectedValue(new Error('metrics read failed'));
  });

  it('shows the boundary inside the page and keeps the h1', async () => {
    render(await ApartmentDashboardPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });
});
