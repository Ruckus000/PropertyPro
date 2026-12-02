/**
 * The portfolio sidebar shows Templates only to a user whose plan has it. The
 * answer comes from GET /api/v1/pm/portfolio/templates (the Templates page's own
 * read, which 403s without access) through usePortfolioTemplates. Off the
 * portfolio pages the read is never asked for.
 */
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEffectiveFeatures } from '@propertypro/shared';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { SidebarProvider } from '@/components/layout/sidebar-context';

const nav = vi.hoisted(() => ({ pathname: '/pm/dashboard/communities' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-user-communities', () => ({ useUserCommunities: () => ({ data: undefined }) }));
vi.mock('@/components/layout/nav-prefetch', () => ({ prefetchNavData: vi.fn() }));
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 0, missingRecords: 0 }),
}));
vi.mock('@/components/billing/upgrade-dialog', () => ({ UpgradeDialog: () => null }));
vi.mock('@/components/layout/community-picker-dialog', () => ({ CommunityPickerDialog: () => null }));

const fetchMock = vi.fn();

function renderIt() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <AppSidebar
          communityId={null}
          communityName={null}
          communityType="condo_718"
          role="property_manager"
          features={getEffectiveFeatures('condo_718', 'professional')}
          plan="professional"
        />
      </SidebarProvider>
    </QueryClientProvider>,
  );
}

const labels = () => screen.getAllByRole('link').map((l) => l.textContent);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  nav.pathname = '/pm/dashboard/communities';
});

describe('AppSidebar: portfolio Templates row', () => {
  it('shows Templates, last, once the read succeeds', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: { templates: [] } }), { status: 200 }));
    renderIt();
    expect(labels()).toEqual(['Communities', 'Reports']);
    await waitFor(() => expect(labels()).toEqual(['Communities', 'Reports', 'Templates']));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/pm/portfolio/templates');
  });

  it('a 403 shows no Templates row', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'no' } }), { status: 403 }),
    );
    renderIt();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(labels()).toEqual(['Communities', 'Reports']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a network error shows no Templates row', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    renderIt();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(labels()).toEqual(['Communities', 'Reports']);
  });

  it('off the portfolio pages the read is never made', async () => {
    nav.pathname = '/dashboard';
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    renderIt();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
