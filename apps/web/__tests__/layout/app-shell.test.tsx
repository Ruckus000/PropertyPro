// @vitest-environment jsdom
/**
 * AppShell: the desktop rail, and the phone's tab row (D23).
 *
 * The desktop is the rail at `lg` and up. Below `lg` the tab row is how a phone
 * navigates (`lg:hidden`); the top bar names the community below `md`
 * (its own test covers the bar). `ShellTopNav` and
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
  AppSidebar: ({ form }: { form?: string }) => (
    <div data-testid={form === 'drawer' ? 'drawer-sidebar' : 'desktop-sidebar'} />
  ),
}));
// Only the tab row is stubbed; the top bar is real.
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

  it('desktop sidebar present; the tab row is phone-only (lg:hidden)', async () => {
    renderShell();

    const sidebar = screen.getByTestId('desktop-sidebar');
    expect(sidebar.parentElement).toHaveClass('hidden', 'lg:block');
    // The tab row is how a phone navigates; at lg the rail stands in for it.
    expect(await screen.findByTestId('top-nav-wrapper')).toHaveClass('lg:hidden');
    // The bar names the community on a phone only (below md).
    expect(screen.getByText('Sunset Condos')).toHaveClass('md:hidden');
    // The tab row sits directly under the top bar, before the page content.
    const header = document.querySelector('header') as HTMLElement;
    expect(header.nextElementSibling?.contains(screen.getByTestId('top-nav'))).toBe(true);
  });

  it('the bar always carries the menu and collapse buttons; search is one control', async () => {
    renderShell();
    await screen.findByTestId('top-nav');

    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveClass('xl:hidden');
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveClass('hidden', 'xl:flex');
    expect(screen.getAllByRole('button', { name: /^Search documents/ })).toHaveLength(1);
  });

  it('no community: the bar says PropertyPro on a phone', async () => {
    nav.pathname = '/select-community';
    renderShell({ plan: null, withCommunity: false });
    await screen.findByTestId('top-nav-wrapper');

    expect(screen.getByText('PropertyPro')).toHaveClass('md:hidden');
    expect(screen.queryByText('Sunset Condos')).toBeNull();
    expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveClass('hidden', 'lg:block');
  });

  // The portfolio pages have no rail, tab row or drawer (this task leaves that to
  // the next); the bar reads "All communities" on a phone and keeps the buttons.
  it('a PM portfolio path has no rail; the bar reads "All communities" on a phone', async () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell({ plan: null, withCommunity: false });

    expect(screen.queryByTestId('desktop-sidebar')).toBeNull();
    expect(screen.getByText('All communities')).toHaveClass('md:hidden');
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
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
