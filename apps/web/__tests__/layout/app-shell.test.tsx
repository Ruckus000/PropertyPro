// @vitest-environment jsdom
/**
 * AppShell: the desktop rail, and the phone's tab row and brand (D23, D29).
 *
 * The desktop is the rail at `lg` and up. Below `lg` the tab row and the top-bar
 * brand are how a phone navigates; both are `lg:hidden`
 * (the brand is shown at every width only on the PM portfolio pages). `ShellTopNav` and
 * `AppSidebar` are stubbed: their own tests cover what they render; this file
 * covers WHERE the shell mounts them.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { getFeaturesForCommunity } from '@propertypro/shared';

const nav = vi.hoisted(() => ({ pathname: '/dashboard' }));
const usePathnameSpy = vi.hoisted(() => vi.fn(() => nav.pathname));
vi.mock('next/navigation', () => ({
  usePathname: usePathnameSpy,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/layout/app-sidebar', () => ({
  AppSidebar: ({ expandedOverride }: { expandedOverride?: boolean }) => (
    <div data-testid={expandedOverride ? 'drawer-sidebar' : 'desktop-sidebar'} />
  ),
}));
// Only the tab row is stubbed; the brand slot (top-nav-slots.tsx, which owns the
// pathname read) is real.
vi.mock('@/components/layout/top-nav-shell', () => ({
  ShellTopNav: () => (
    <div data-testid="top-nav-wrapper" className="lg:hidden">
      <nav aria-label="Main navigation" data-testid="top-nav" />
    </div>
  ),
}));
vi.mock('@/components/layout/profile-menu', () => ({ ProfileMenu: () => null }));
vi.mock('@/components/notifications/notification-bell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/layout/shell-breadcrumbs', () => ({ ShellBreadcrumbs: () => null }));
vi.mock('@/components/help/help-widget-provider', () => ({
  HelpWidgetProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useHelpWidget: () => ({ toggle: vi.fn() }),
}));
vi.mock('@/components/help/help-widget', () => ({ HelpWidget: () => null }));
vi.mock('@/components/help/help-deep-link-handler', () => ({ HelpDeepLinkHandler: () => null }));
vi.mock('@/components/shared/page-header-help-button', () => ({ PageHeaderHelpButton: () => null }));
vi.mock('@/components/banners/free-access-banner', () => ({ FreeAccessBanner: () => null }));
vi.mock('@/components/billing/subscription-billing-banners', () => ({
  SubscriptionBillingBanners: () => null,
}));
vi.mock('@/components/demo/DemoTrialBanner', () => ({ DemoTrialBanner: () => null }));
vi.mock('@/components/command-palette', () => ({ CommandPalette: () => null }));

import { AppShell } from '@/components/layout/app-shell';

function renderShell({ plan = 'professional', withCommunity = true }: { plan?: string | null; withCommunity?: boolean } = {}) {
  return render(
    <AppShell
      user={{ id: 'u1', fullName: 'Pat Manager', email: 'pat@example.test' }}
      community={withCommunity ? { id: 7, name: 'Sunset Condos', type: 'condo_718', plan } : null}
      role={withCommunity ? 'property_manager' : null}
      features={withCommunity ? getFeaturesForCommunity('condo_718') : null}
      resourceAccess={null}
      initialNav={null}
    >
      <p>page body</p>
    </AppShell>,
  );
}

describe('AppShell: the desktop rail', () => {
  beforeEach(() => {
    nav.pathname = '/dashboard';
    usePathnameSpy.mockClear();
  });

  it('desktop sidebar present; the tab row and brand are phone-only (lg:hidden)', async () => {
    renderShell();

    const sidebar = screen.getByTestId('desktop-sidebar');
    expect(sidebar.parentElement).toHaveClass('hidden', 'lg:block');
    // The tab row is how a phone navigates; at lg the rail stands in for it.
    expect(await screen.findByTestId('top-nav-wrapper')).toHaveClass('lg:hidden');
    // So is the brand: the rail's own header names the community at lg.
    const brand = (await screen.findByText('Sunset Condos')).closest('div')?.parentElement;
    expect(brand).toHaveClass('lg:hidden');
    // The tab row sits directly under the top bar, before the page content.
    const header = document.querySelector('header') as HTMLElement;
    expect(header.nextElementSibling?.contains(screen.getByTestId('top-nav'))).toBe(true);
  });

  it('phone with a community: no hamburger (the tabs are the way in), search collapses to an icon', async () => {
    renderShell();
    await screen.findByTestId('top-nav');

    expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
    const search = screen.getByRole('button', { name: /^Search documents/ });
    expect(search).toHaveClass('w-11', 'lg:w-full');
    // The search field is an icon on a phone and the full field again from lg.
    expect(screen.getByRole('search')).toHaveClass('flex-none', 'lg:flex-1');
  });

  it('phone with no community: the hamburger and drawer stay, there is no brand', async () => {
    nav.pathname = '/select-community';
    renderShell({ plan: null, withCommunity: false });
    // Let the dynamically loaded brand slot mount if it is going to.
    await screen.findByTestId('top-nav-wrapper');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveClass('lg:hidden');
    expect(screen.getByRole('button', { name: /^Search documents/ })).not.toHaveClass('w-11');
    expect(screen.queryByText('Sunset Condos')).toBeNull();
    // With nothing to tab through the rail is the only navigation at lg and up.
    expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveClass('hidden', 'lg:block');
    expect(document.querySelector('header')).not.toHaveTextContent('PropertyPro');
  });

  // The portfolio pages have no rail, tab row or drawer: the brand links home and
  // the Communities toolbar links to Reports and Templates. (No tabs is pinned by
  // top-nav-model / top-nav-shell; ShellTopNav is mocked here.)
  it('a PM portfolio path has no rail and no hamburger; the brand links home at every width', async () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell({ plan: null, withCommunity: false });

    expect(screen.queryByTestId('desktop-sidebar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
    const brand = await screen.findByRole('link', { name: 'PropertyPro, all communities' });
    expect(brand).toHaveAttribute('href', '/pm/dashboard/communities');
    expect(brand.parentElement).not.toHaveClass('lg:hidden');
    expect(brand.parentElement).toHaveClass('lg:flex-none', 'lg:shrink-0');
  });

  it('a community-scoped /pm page keeps the rail', async () => {
    nav.pathname = '/pm/website';
    renderShell();

    expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveClass('hidden', 'lg:block');
  });

  it('renders the desktop rail with no build variable read', async () => {
    // The shell once read NEXT_PUBLIC_TOP_NAV_ENABLED at module load, so the stub
    // only bites on a fresh copy of the module: a plain import would never see it.
    vi.stubEnv('NEXT_PUBLIC_TOP_NAV_ENABLED', 'true');
    try {
      vi.resetModules();
      const { AppShell: FreshShell } = await import('@/components/layout/app-shell');
      render(
        <FreshShell
          user={{ id: 'u1', fullName: 'Pat Manager', email: 'pat@example.test' }}
          community={{ id: 7, name: 'Sunset Condos', type: 'condo_718', plan: 'professional' }}
          role="property_manager"
          features={getFeaturesForCommunity('condo_718')}
          resourceAccess={null}
          initialNav={null}
        >
          <p>page body</p>
        </FreshShell>,
      );

      expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveClass('hidden', 'lg:block');
      expect(await screen.findByTestId('top-nav-wrapper')).toHaveClass('lg:hidden');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
