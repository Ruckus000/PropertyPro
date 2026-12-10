/**
 * axe audit of the shell: the full sidebar, the rail, the drawer (open, through
 * the real AppShell and the real Sheet), the top bar and the open profile menu.
 *
 * Each clean case first asserts what it audits rendered; each probe then breaks
 * one element in that case's own region and shows axe goes red there, so the
 * clean pass is not vacuous. The full and rail cases are the same DOM (the form
 * is CSS alone: `data-form`), so their probes differ only in the region they
 * break and the `data-form` they ran under.
 *
 * Colour contrast is the one rule switched off, because jsdom computes no
 * layout or colour. Contrast is pinned elsewhere, from the tokens.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getEffectiveFeatures } from '@propertypro/shared';
import { renderSidebar } from '../layout/fixtures/sidebar-test-kit';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/use-user-communities', () => ({
  useUserCommunities: () => ({ data: [], isPending: false, isError: false }),
}));
// Directory carries a count of 2.
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 2, missingRecords: 0 }),
}));
vi.mock('@/hooks/use-user-community-count', () => ({
  useUserCommunityCount: () => ({ data: 2 }),
}));
vi.mock('@/hooks/use-add-community', () => ({
  useAddCommunityAccess: () => ({ data: { allowed: false } }),
}));
vi.mock('@/lib/supabase/client', () => ({
  createBrowserClient: () => ({ auth: { signOut: vi.fn() } }),
}));
vi.mock('@/components/help/help-widget-provider', () => ({
  HelpWidgetProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useHelpWidget: () => ({ toggle: vi.fn(), available: true }),
}));
vi.mock('@/components/notifications/notification-bell', () => ({
  NotificationBell: () => (
    <button type="button" aria-label="Notifications">
      Bell
    </button>
  ),
}));
vi.mock('@/components/help/help-docs-modal', () => ({ HelpDocsModal: () => null }));
vi.mock('@/components/help/help-deep-link-handler', () => ({ HelpDeepLinkHandler: () => null }));
vi.mock('@/components/layout/shell-breadcrumbs', () => ({ ShellBreadcrumbs: () => null }));
vi.mock('@/components/banners/free-access-banner', () => ({ FreeAccessBanner: () => null }));
vi.mock('@/components/billing/subscription-billing-banners', () => ({
  SubscriptionBillingBanners: () => null,
}));
vi.mock('@/components/demo/DemoTrialBanner', () => ({ DemoTrialBanner: () => null }));
vi.mock('@/components/command-palette', () => ({ CommandPalette: () => null }));

import { AppShell } from '@/components/layout/app-shell';
import { AppTopBar } from '@/components/layout/app-top-bar';
import { SidebarProvider } from '@/components/layout/sidebar-context';

beforeEach(() => {
  // Radix Sheet and dropdown read these in jsdom.
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const axeOptions = { rules: { 'color-contrast': { enabled: false } } };
const audit = (el: Element) => axe(el, axeOptions);
const ruleIds = async (el: Element) => (await audit(el)).violations.map((v) => v.id);

// Apartment on Essentials: Leases is plan-locked. Directory has a count; the
// dashboard is the selected row.
const lockedProps = { plan: 'essentials', communityType: 'apartment' } as const;

function expectRows(scope: HTMLElement) {
  const nav = within(scope).getByRole('navigation', { name: 'Main navigation' });
  expect(within(nav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
  expect(within(nav).getByRole('button', { name: 'Leases, included in a higher plan' })).toBeTruthy();
  expect(within(nav).getByRole('link', { name: /Directory/ }).getAttribute('aria-label')).toMatch(/2/);
  return nav;
}

describe('sidebar — axe', () => {
  it('the full sidebar, with a locked row, a count and a selected row, has no violations', async () => {
    const { container } = renderSidebar({ ...lockedProps, initialNav: { expanded: true, closed: [] } });
    expect(container.querySelector('[data-form="auto"]')).toHaveAttribute('data-expanded', 'true');
    expectRows(container);
    expect(await audit(container)).toHaveNoViolations();
  });

  it('probe: full — a group toggle pointing at a list that does not exist is caught', async () => {
    const { container } = renderSidebar({ ...lockedProps, initialNav: { expanded: true, closed: [] } });
    const toggle = container.querySelector('button[aria-expanded][aria-controls]');
    expect(toggle).not.toBeNull();
    toggle!.setAttribute('aria-controls', 'no-such-list');
    expect(await ruleIds(container)).toContain('aria-valid-attr-value');
  });

  it('the rail, with a locked row, a count and a selected row, has no violations', async () => {
    const { container } = renderSidebar({ ...lockedProps, form: 'rail' });
    expect(container.querySelector('[data-form="rail"]')).not.toBeNull();
    expectRows(container);
    expect(await audit(container)).toHaveNoViolations();
  });

  it('probe: rail — a row stripped of its name (the label is sr-only here) is caught', async () => {
    const { container } = renderSidebar({ ...lockedProps, form: 'rail' });
    const nav = expectRows(container);
    const locked = within(nav).getByRole('button', { name: 'Leases, included in a higher plan' });
    locked.removeAttribute('aria-label');
    locked.querySelector('[data-nav-label]')!.textContent = '';
    expect(await ruleIds(container)).toContain('button-name');
  });
});

describe('top bar — axe', () => {
  function renderBar() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <SidebarProvider>
          <AppTopBar
            userName="Pat Manager"
            userEmail="pat@example.test"
            communityId={7}
            communityName="Sunset Condos"
            role="property_manager"
            isUnitOwner={false}
            designation={null}
            plan="professional"
            menuButtonRef={{ current: null }}
          />
        </SidebarProvider>
      </QueryClientProvider>,
    );
  }

  it('has no violations', async () => {
    const { container } = renderBar();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open navigation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Search documents, residents, meetings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pat Manager account menu' })).toBeTruthy();
    expect(await audit(container)).toHaveNoViolations();
  });

  it('probe: the menu button without its name is caught', async () => {
    const { container } = renderBar();
    screen.getByRole('button', { name: 'Open navigation' }).removeAttribute('aria-label');
    expect(await ruleIds(container)).toContain('button-name');
  });

  it('the open profile menu has no violations', async () => {
    renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Pat Manager account menu' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Pat Manager')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Log out' })).toBeTruthy();
    // The menu is portalled to <body>, outside every landmark, so auditing the
    // document would only report axe's page-level `region` rule about the portal
    // itself. Audit the menu, which is the thing this case is about.
    expect(await audit(menu)).toHaveNoViolations();
  });

  it('probe: profile menu — an invalid role on an item is caught', async () => {
    renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Pat Manager account menu' }));
    const menu = await screen.findByRole('menu');
    within(menu).getByRole('menuitem', { name: 'Settings' }).setAttribute('aria-checked', 'maybe');
    expect(await ruleIds(menu)).toContain('aria-valid-attr-value');
  });
});

describe('drawer — axe', () => {
  function renderShell(props: { plan?: string; type?: 'condo_718' | 'apartment' } = {}) {
    const type = props.type ?? 'condo_718';
    const plan = props.plan ?? 'professional';
    return render(
      <AppShell
        user={{ id: 'u1', fullName: 'Pat Manager', email: 'pat@example.test' }}
        community={{ id: 7, name: 'Sunset Condos', type, plan, timezone: 'America/New_York' }}
        role="property_manager"
        features={getEffectiveFeatures(type, plan as never)}
        resourceAccess={null}
        initialNav={null}
      >
        <p>page body</p>
      </AppShell>,
      { wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider> },
    );
  }

  async function openDrawer() {
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const drawer = await screen.findByRole('dialog', { name: 'Navigation menu' });
    expect(within(drawer).getByRole('button', { name: 'Close navigation' })).toBeTruthy();
    expect(within(drawer).getByRole('navigation', { name: 'Main navigation' })).toBeTruthy();
    return drawer;
  }

  it('the open drawer, through the real AppShell and Sheet, has no violations', async () => {
    renderShell({ plan: 'essentials', type: 'apartment' });
    const drawer = await openDrawer();
    expectRows(drawer);
    // Sheet portals out of the shell: audit the document, which is the open drawer plus the inert page.
    expect(await audit(document.body)).toHaveNoViolations();
  });

  it('probe: drawer — the Close button without its name is caught', async () => {
    renderShell();
    const drawer = await openDrawer();
    within(drawer).getByRole('button', { name: 'Close navigation' }).removeAttribute('aria-label');
    expect(await ruleIds(document.body)).toContain('button-name');
  });

  it('the upgrade dialog opened from a row in the real drawer hands focus back to that row on Escape', async () => {
    const user = userEvent.setup();
    renderShell({ plan: 'essentials', type: 'apartment' });
    const drawer = await openDrawer();
    const row = within(drawer).getByRole('button', { name: 'Leases, included in a higher plan' });
    await user.click(row);

    // `hidden: true`: while the upgrade dialog is open Radix marks the drawer aria-hidden.
    await waitFor(() => expect(screen.getAllByRole('dialog', { hidden: true })).toHaveLength(2));

    await user.keyboard('{Escape}');

    // Only the upgrade dialog closes; the drawer stays, and the row has focus again.
    await waitFor(() => expect(screen.getAllByRole('dialog', { hidden: true })).toHaveLength(1));
    expect(screen.getByRole('dialog', { name: 'Navigation menu' })).toBeTruthy();
    await waitFor(() => expect(row).toHaveFocus());
  });
});
