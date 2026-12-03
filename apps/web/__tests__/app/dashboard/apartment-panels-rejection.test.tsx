/**
 * A rejected metrics read must REJECT out of the panels, so Next hands it to the
 * error boundary. Swallowing it into a zero or an empty dashboard would draw a
 * failed load as good news.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/dashboard/apartment-dashboard', () => ({ ApartmentDashboard: () => null }));
vi.mock('@/components/onboarding/onboarding-checklist', () => ({ OnboardingChecklist: () => null }));
vi.mock('@/components/website-home/website-live-card', () => ({ WebsiteLiveCard: () => null }));

import { ApartmentDashboardPanels } from '@/components/dashboard/apartment-dashboard-panels';

describe('ApartmentDashboardPanels: a failed metrics read', () => {
  it('rejects instead of rendering a zero', async () => {
    const metricsPromise = Promise.reject(new Error('metrics read failed'));
    await expect(
      ApartmentDashboardPanels({
        metricsPromise,
        pendingPromise: Promise.resolve([]),
        websiteCardPromise: Promise.resolve(null),
        communityId: 42,
        userId: 'user-1',
        celebrationNextStep: null,
        canWriteAnnouncements: false,
        canManageResidents: false,
      }),
    ).rejects.toThrow('metrics read failed');
  });
});
