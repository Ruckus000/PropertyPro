// @vitest-environment jsdom
/**
 * AppShell on a PM portfolio page, with the REAL sidebar: the portfolio's way
 * home (Communities) is in the desktop sidebar and in the drawer, the drawer
 * has a Close button, and its rows are 2.75rem. (app-shell.test.tsx stubs the
 * sidebar and covers the drawer's behaviour.)
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('next/navigation', () => ({
  usePathname: () => '/pm/dashboard/communities',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-user-communities', () => ({
  useUserCommunities: () => ({ data: undefined, isPending: true, isError: false }),
}));
vi.mock('@/components/layout/profile-menu', () => ({ ProfileMenu: () => null }));
vi.mock('@/components/notifications/notification-bell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/layout/shell-breadcrumbs', () => ({ ShellBreadcrumbs: () => null }));
vi.mock('@/components/help/help-widget-provider', () => ({
  HelpWidgetProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useHelpWidget: () => ({ toggle: vi.fn(), available: true }),
}));
vi.mock('@/components/help/help-docs-modal', () => ({ HelpDocsModal: () => null }));
vi.mock('@/components/help/help-deep-link-handler', () => ({ HelpDeepLinkHandler: () => null }));
vi.mock('@/components/banners/free-access-banner', () => ({ FreeAccessBanner: () => null }));
vi.mock('@/components/billing/subscription-billing-banners', () => ({
  SubscriptionBillingBanners: () => null,
}));
vi.mock('@/components/demo/DemoTrialBanner', () => ({ DemoTrialBanner: () => null }));
vi.mock('@/components/command-palette', () => ({ CommandPalette: () => null }));

import { AppShell } from '@/components/layout/app-shell';

afterEach(cleanup);

function renderPortfolioShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AppShell
        user={{ id: 'u1', fullName: 'Pat Manager', email: 'pat@example.test' }}
        community={null}
        role="property_manager"
        features={null}
        resourceAccess={null}
        initialNav={null}
      >
        <p>page body</p>
      </AppShell>
    </QueryClientProvider>,
  );
}

describe('AppShell on a PM portfolio page, real sidebar', () => {
  it('the desktop sidebar has the Communities link: the way home', async () => {
    renderPortfolioShell();
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(nav.closest('.hidden.md\\:block')).not.toBeNull();
    expect(within(nav).getByRole('link', { name: 'Communities' })).toHaveAttribute(
      'href',
      '/pm/dashboard/communities',
    );
  });

  it('the drawer has it too, a Close button, and 2.75rem rows; the page is usable until it opens', async () => {
    renderPortfolioShell();
    const column = document.querySelector('header')!.parentElement as HTMLElement;
    expect(column).not.toHaveAttribute('inert');

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }));

    const dialog = await screen.findByRole('dialog', { name: 'Navigation menu' });
    const link = within(dialog).getByRole('link', { name: 'Communities' });
    expect(link).toHaveAttribute('href', '/pm/dashboard/communities');
    expect(link).toHaveClass('h-11');
    expect(within(dialog).getByRole('button', { name: 'Close navigation' })).toBeInTheDocument();
    expect(column).toHaveAttribute('inert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close navigation' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(column).not.toHaveAttribute('inert');
  });
});
