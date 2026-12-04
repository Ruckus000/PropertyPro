/**
 * The apartment dashboard carries the "Documents to Sign" card, as the condo
 * dashboard does. It was mounted nowhere for apartments, so a tenant asked to
 * sign had no way in from their home page.
 *
 * Same gates as the condo page: only the plan's effective features decide, a
 * failed read leaves the card out without blanking the page, and under a support
 * session the loader is told so (it then hands back no signing link).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';

const { requireAuthMock, requireMembershipMock, pendingMock, logFailureMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  requireMembershipMock: vi.fn(),
  pendingMock: vi.fn(),
  logFailureMock: vi.fn(),
}));

let requestHeaders = new Headers();

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => requestHeaders) }));
vi.mock('@/lib/request/page-auth-context', () => ({ requirePageAuthenticatedUserId: requireAuthMock }));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: requireMembershipMock,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: () => ({ communityId: 42 }),
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/queries/apartment-metrics', () => ({
  loadApartmentMetrics: vi.fn(async () => ({ communityName: 'Sunset Ridge', firstName: 'Pat', announcements: [] })),
}));
vi.mock('@/lib/services/esign-service', () => ({ listMyPendingForActor: pendingMock }));
vi.mock('@/lib/services/esign/log', () => ({ logFailure: logFailureMock }));
vi.mock('@/lib/dashboard/load-website-live-card', () => ({ loadWebsiteLiveCard: vi.fn(async () => null) }));
vi.mock('@/components/website-home/website-live-card', () => ({ WebsiteLiveCard: () => null }));
vi.mock('@/components/onboarding/onboarding-checklist', () => ({ OnboardingChecklist: () => null }));
vi.mock('@/components/dashboard/apartment-dashboard', () => ({
  ApartmentDashboard: function ApartmentDashboard() {
    return null;
  },
}));
vi.mock('@/components/shared/page-header', () => ({ PageHeader: () => null }));
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: () => null }));

import { ApartmentDashboard } from '@/components/dashboard/apartment-dashboard';
import ApartmentDashboardPage from '@/app/(authenticated)/dashboard/apartment/page';

async function elementsOf(node: ReactNode, expand: string[]): Promise<ReactElement[]> {
  if (Array.isArray(node)) return (await Promise.all(node.map((n) => elementsOf(n, expand)))).flat();
  if (!node || typeof node !== 'object' || !('type' in node)) return [];
  const el = node as ReactElement<{ children?: ReactNode }>;
  const type = el.type as { name?: string };
  const rendered =
    typeof el.type === 'function' && expand.includes(type.name ?? '')
      ? await (el.type as (props: unknown) => Promise<ReactNode>)(el.props)
      : el.props?.children;
  return [el, ...(await elementsOf(rendered, expand))];
}

async function dashboardProps(plan: string) {
  requireMembershipMock.mockResolvedValue({
    role: 'resident',
    isUnitOwner: false,
    isAdmin: false,
    communityType: 'apartment',
    subscriptionPlan: plan,
  });
  const tree = await elementsOf(await ApartmentDashboardPage({ searchParams: Promise.resolve({}) }), [
    'ApartmentDashboardPanels',
  ]);
  const dashboard = tree.find((e) => e.type === ApartmentDashboard);
  if (!dashboard) throw new Error('ApartmentDashboard was not rendered');
  return dashboard.props as { pendingSigners: unknown[] | null };
}

const ROW = {
  signerId: 7,
  title: 'Lease Addendum',
  expiresAt: new Date('2026-12-20T05:00:00Z'),
  submissionExternalId: 'sub-1',
  slug: 'abc',
  canSign: true,
  waitingFor: null,
};

describe('apartment dashboard: Documents to Sign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestHeaders = new Headers();
    requireAuthMock.mockResolvedValue('user-1');
    pendingMock.mockResolvedValue([ROW]);
  });

  it('hands the dashboard the requests that wait on this person, dates as text', async () => {
    const props = await dashboardProps('operations_plus');
    expect(pendingMock).toHaveBeenCalledWith(42, 'user-1', { support: false });
    expect(props.pendingSigners).toEqual([{ ...ROW, expiresAt: '2026-12-20T05:00:00.000Z' }]);
  });

  it('reads nothing on a plan without e-sign', async () => {
    const props = await dashboardProps('essentials');
    expect(pendingMock).not.toHaveBeenCalled();
    expect(props.pendingSigners).toEqual([]);
  });

  it('tells the loader a support session is on', async () => {
    requestHeaders = new Headers({ 'x-support-session-id': 'sess-1', 'x-support-community-id': '42' });
    await dashboardProps('operations_plus');
    expect(pendingMock).toHaveBeenCalledWith(42, 'user-1', { support: true });
  });

  it('renders the rest of the dashboard when the read fails, and says the read failed', async () => {
    pendingMock.mockRejectedValue(new Error('db down'));
    const props = await dashboardProps('operations_plus');
    // null is "could not read"; [] is "nobody is waiting". The dashboard draws them differently.
    expect(props.pendingSigners).toBeNull();
    expect(logFailureMock).toHaveBeenCalledTimes(1);
  });
});
