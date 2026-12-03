/**
 * The apartment dashboard says so when a read failed, instead of hiding the part
 * that failed or drawing it as zero.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ApartmentMetrics } from '@/lib/queries/apartment-metrics';

vi.mock('@/components/dashboard/apartment-metrics', () => ({ ApartmentMetricsCards: () => null }));
vi.mock('@/components/dashboard/dashboard-announcements', () => ({ DashboardAnnouncements: () => null }));

import { ApartmentDashboard } from '@/components/dashboard/apartment-dashboard';

const METRICS = { announcements: [] } as unknown as ApartmentMetrics;

function renderDashboard(pendingSigners: Parameters<typeof ApartmentDashboard>[0]['pendingSigners']) {
  render(
    <ApartmentDashboard
      metrics={METRICS}
      communityId={7}
      canWriteAnnouncements={false}
      canManageResidents={false}
      pendingSigners={pendingSigners}
    />,
  );
}

describe('apartment dashboard: Signatures waiting', () => {
  it('says it could not load signatures, with a link that reloads the page', () => {
    renderDashboard(null);
    const section = screen.getByRole('region', { name: 'Signatures waiting' });
    expect(within(section).getByText("Couldn't load signatures")).toBeVisible();
    expect(within(section).getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/dashboard/apartment?communityId=7',
    );
  });

  it('draws nothing when nobody is waiting', () => {
    renderDashboard([]);
    expect(screen.queryByText("Couldn't load signatures")).toBeNull();
    expect(screen.queryByRole('region', { name: 'Signatures waiting' })).toBeNull();
  });

  it('keeps the Quick actions heading the e2e spec looks for', () => {
    renderDashboard(null);
    expect(screen.getByRole('heading', { name: 'Quick actions' })).toBeVisible();
  });
});
