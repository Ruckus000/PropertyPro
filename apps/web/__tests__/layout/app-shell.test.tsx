// @vitest-environment jsdom
/**
 * AppShell: where the shell mounts the one navigation at every width.
 *
 * The desktop instance is one AppSidebar in a `hidden md:block` wrapper, on
 * community, portfolio and no-community pages alike (its form, rail or full, is
 * CSS inside the sidebar). Below `xl` the menu button opens the drawer: a Sheet
 * with a second instance that exists only while open. `AppSidebar` is stubbed
 * (its own tests cover what it renders; a second file mounts the real one), so
 * this file covers WHERE the shell mounts it and how the drawer behaves.
 */
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFeaturesForCommunity } from '@propertypro/shared';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const nav = vi.hoisted(() => ({ pathname: '/dashboard' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

// The drawer's stub carries what a real drawer sidebar does for the shell: a Close
// button, a link that reports the navigation, and a dialog opened from inside it
// (the upgrade dialog and the community picker live in the sidebar).
function InnerDialogOpener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open upgrade
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Upgrade plan</DialogTitle>
          <DialogDescription>Plans</DialogDescription>
          <button type="button">Inside the dialog</button>
        </DialogContent>
      </Dialog>
    </>
  );
}
vi.mock('@/components/layout/app-sidebar', () => ({
  AppSidebar: ({
    form,
    onNavigate,
    onClose,
    top,
  }: {
    form?: string;
    onNavigate?: () => void;
    onClose?: () => void;
    top?: React.ReactNode;
  }) =>
    form === 'drawer' ? (
      <div data-testid="drawer-sidebar">
        {top}
        <button type="button" onClick={onClose}>
          Close navigation
        </button>
        <a
          href="#communities"
          onClick={(e) => {
            e.preventDefault();
            onNavigate?.();
          }}
        >
          Communities
        </a>
        <InnerDialogOpener />
      </div>
    ) : (
      <nav aria-label="Main navigation" data-testid="desktop-sidebar" />
    ),
}));
vi.mock('@/components/layout/profile-menu', () => ({ ProfileMenu: () => null }));
vi.mock('@/components/notifications/notification-bell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/layout/shell-breadcrumbs', () => ({
  ShellBreadcrumbs: () => <span data-testid="crumbs" />,
  readPageTitle: () => undefined,
}));
vi.mock('@/components/help/help-widget-provider', () => ({
  HelpWidgetProvider: ({ children, available }: { children: React.ReactNode; available?: boolean }) => (
    <>
      <span data-testid="help-provider" data-available={String(available)} />
      {children}
    </>
  ),
  useHelpWidget: () => ({ toggle: vi.fn(), available: true }),
}));
vi.mock('@/components/help/help-deep-link-handler', () => ({
  HelpDeepLinkHandler: () => <span data-testid="help-deep-link" />,
}));
vi.mock('@/components/help/help-docs-modal', () => ({
  HelpDocsModal: ({ communityId }: { communityId: number }) => (
    <span data-testid="help-dialog">{communityId}</span>
  ),
}));
vi.mock('@/components/shared/page-header-help-button', () => ({ PageHeaderHelpButton: () => null }));
vi.mock('@/components/banners/free-access-banner', () => ({ FreeAccessBanner: () => <span data-testid="free-banner" /> }));
vi.mock('@/components/billing/subscription-billing-banners', () => ({
  SubscriptionBillingBanners: () => <span data-testid="billing-banners" />,
}));
vi.mock('@/components/demo/DemoTrialBanner', () => ({ DemoTrialBanner: () => null }));
vi.mock('@/components/command-palette', () => ({ CommandPalette: () => null }));
// The chip itself is covered by next-deadline.test.tsx; here only WHERE the shell mounts it.
vi.mock('@/components/layout/next-deadline', () => ({
  NextDeadline: ({ variant, communityId, onNavigate }: { variant: string; communityId: number; onNavigate?: () => void }) => (
    <span data-testid={`next-deadline-${variant}`} onClick={onNavigate}>
      {communityId}
    </span>
  ),
}));

const freshness = vi.hoisted(() => ({ calls: [] as Array<[number, string]> }));
vi.mock('@/hooks/use-next-deadline', () => ({
  useNextDeadlineFreshness: (communityId: number, pathname: string) => {
    freshness.calls.push([communityId, pathname]);
  },
}));

import { AppShell } from '@/components/layout/app-shell';

interface ShellOpts {
  withCommunity?: boolean;
  type?: 'condo_718' | 'hoa_720' | 'apartment';
  role?: 'property_manager' | 'resident';
  isUnitOwner?: boolean;
  designation?: string | null;
  subscriptionStatus?: string | null;
  freeAccessExpiresAt?: Date | null;
}

function shellElement({
  withCommunity = true,
  type = 'condo_718',
  role = 'property_manager',
  isUnitOwner,
  designation,
  subscriptionStatus,
  freeAccessExpiresAt,
}: ShellOpts = {}) {
  return (
    <AppShell
      user={{ id: 'u1', fullName: 'Pat Manager', email: 'pat@example.test' }}
      community={withCommunity ? { id: 7, name: 'Sunset Condos', type, plan: 'professional', timezone: 'America/New_York' } : null}
      role={withCommunity ? role : null}
      isUnitOwner={isUnitOwner}
      designation={designation}
      subscriptionStatus={subscriptionStatus}
      freeAccessExpiresAt={freeAccessExpiresAt}
      features={withCommunity ? getFeaturesForCommunity(type) : null}
      resourceAccess={null}
      initialNav={null}
    >
      <p>page body</p>
    </AppShell>
  );
}
const renderShell = (opts: ShellOpts = {}) => render(shellElement(opts));

/** The column that holds the bar and `main`; the shell makes it inert while the drawer is open. */
const mainColumn = () => document.querySelector('header')!.parentElement as HTMLElement;
// `hidden: true`: while a dialog is open Radix marks everything outside it aria-hidden.
const menuButton = () => screen.getByRole('button', { name: 'Open navigation', hidden: true });
const drawer = () => screen.queryByTestId('drawer-sidebar')?.closest<HTMLElement>('[role="dialog"]') ?? null;

/** A controllable `matchMedia` for the one query the shell subscribes to. */
function stubMatchMedia() {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  let matches = false;
  const query = vi.fn((media: string) => ({
    media,
    get matches() {
      return matches;
    },
    // Only the shell's query is tracked: other components may ask matchMedia too.
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => {
      if (media === '(min-width: 1280px)') listeners.add(l);
    },
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.delete(l),
  }));
  vi.stubGlobal('matchMedia', query);
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: query });
  return {
    query,
    listeners,
    set(next: boolean) {
      matches = next;
      listeners.forEach((l) => l({ matches: next }));
    },
  };
}

beforeEach(() => {
  nav.pathname = '/dashboard';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AppShell: the desktop sidebar', () => {
  it.each([
    ['a community page', '/dashboard', true],
    ['a PM portfolio page', '/pm/dashboard/communities', false],
    ['a page with no community', '/select-community', false],
  ])('exactly one desktop sidebar, in a `hidden md:block` wrapper, on %s', (_label, path, withCommunity) => {
    nav.pathname = path;
    renderShell({ withCommunity });

    const sidebars = screen.getAllByTestId('desktop-sidebar');
    expect(sidebars).toHaveLength(1);
    expect(sidebars[0]!.parentElement).toHaveClass('hidden', 'md:block');
    expect(sidebars[0]!.parentElement).not.toHaveClass('lg:block');
  });

  it('has no tab row: the bar is followed by the page, and the only navigation is the sidebar', () => {
    renderShell();
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByTestId('desktop-sidebar')).toBeInTheDocument();
    const header = document.querySelector('header') as HTMLElement;
    expect(header.nextElementSibling?.querySelector('nav')).toBeNull();
  });

  it('the bar names the community on a phone, and carries the menu and collapse buttons', () => {
    renderShell();
    expect(screen.getByText('Sunset Condos', { selector: 'header span' })).toHaveClass('md:hidden');
    expect(menuButton()).toHaveClass('xl:hidden');
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveClass('hidden', 'xl:flex');
    expect(screen.getAllByRole('button', { name: /^Search documents/ })).toHaveLength(1);
  });

  it('with no community the bar says PropertyPro on a phone', () => {
    nav.pathname = '/select-community';
    renderShell({ withCommunity: false });
    expect(screen.getByText('PropertyPro')).toHaveClass('md:hidden');
    expect(screen.queryByText('Sunset Condos')).toBeNull();
  });

  it('a PM portfolio path reads "All communities" on a phone', () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell({ withCommunity: false });
    expect(screen.getByText('All communities')).toHaveClass('md:hidden');
  });
});

describe('AppShell: the help dialog', () => {
  it('mounts the dialog and the deep-link handler when there is a role and a community, with no env var', async () => {
    renderShell();
    expect(await screen.findByTestId('help-dialog')).toHaveTextContent('7');
    expect(screen.getByTestId('help-deep-link')).toBeInTheDocument();
    expect(screen.getByTestId('help-provider')).toHaveAttribute('data-available', 'true');
  });

  it('mounts neither, and marks help unavailable, when there is no community', async () => {
    renderShell({ withCommunity: false });
    expect(screen.getByTestId('help-provider')).toHaveAttribute('data-available', 'false');
    // The dialog is lazy: give a wrongly mounted one the chance to appear.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('help-dialog')).toBeNull();
    expect(screen.queryByTestId('help-deep-link')).toBeNull();
  });
});

describe('AppShell: Next deadline', () => {
  const seated = { role: 'resident', isUnitOwner: true, designation: 'board_member' } as const;

  it('a manager of a condo gets it in the bar, and at the top of the drawer once opened', async () => {
    renderShell();
    const bar = await screen.findByTestId('next-deadline-bar');
    expect(bar.closest('header')).not.toBeNull();
    expect(bar).toHaveTextContent('7');
    expect(screen.queryByTestId('next-deadline-drawer')).toBeNull();
    await userEvent.click(menuButton());
    const inDrawer = await screen.findByTestId('next-deadline-drawer');
    expect(drawer()).toContainElement(inDrawer);
  });

  it('the shell keeps the answer fresh for the community and path, only where the chip is mounted', async () => {
    freshness.calls.length = 0;
    nav.pathname = '/documents';
    renderShell();
    await screen.findByTestId('next-deadline-bar');
    expect(freshness.calls.at(-1)).toEqual([7, '/documents']);
    cleanup();
    freshness.calls.length = 0;
    renderShell({ type: 'apartment' });
    await new Promise((r) => setTimeout(r, 30));
    expect(freshness.calls).toEqual([]);
  });

  it('tapping the chip in the drawer closes the drawer; the bar chip is given nothing to close', async () => {
    renderShell();
    await userEvent.click(menuButton());
    const inDrawer = await screen.findByTestId('next-deadline-drawer');
    expect(drawer()).not.toBeNull();
    await userEvent.click(inDrawer);
    await waitFor(() => expect(drawer()).toBeNull());
  });

  it('a seated unit owner gets it', async () => {
    renderShell(seated);
    expect(await screen.findByTestId('next-deadline-bar')).toBeInTheDocument();
  });

  it.each([
    ['an owner without a seat', { role: 'resident', isUnitOwner: true, designation: null }],
    ['a tenant', { role: 'resident', isUnitOwner: false, designation: null }],
    ['an apartment manager', { type: 'apartment' }],
    ['a lapsed manager', { subscriptionStatus: 'canceled' }],
  ] as const)('%s gets neither slot, and no chip chunk is mounted', async (_l, opts) => {
    renderShell(opts as ShellOpts);
    await userEvent.click(menuButton());
    await screen.findByTestId('drawer-sidebar');
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('next-deadline-bar')).toBeNull();
    expect(screen.queryByTestId('next-deadline-drawer')).toBeNull();
  });

  it('a portfolio page gets none even with a community in scope', async () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('next-deadline-bar')).toBeNull();
  });

  it('a seated owner of a lapsed community still gets it', async () => {
    renderShell({ ...seated, subscriptionStatus: 'canceled' });
    expect(await screen.findByTestId('next-deadline-bar')).toBeInTheDocument();
  });

  it('a PM portfolio page and a page with no community get none', async () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell({ withCommunity: false });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('next-deadline-bar')).toBeNull();
  });
});

describe('AppShell: the drawer', () => {
  it('is closed at first: no dialog, no drawer sidebar, the column is not inert', () => {
    renderShell();
    expect(drawer()).toBeNull();
    expect(screen.queryByTestId('drawer-sidebar')).toBeNull();
    expect(mainColumn()).not.toHaveAttribute('inert');
  });

  it('opens from the menu button as a left sheet, 18rem, named "Navigation menu", with the drawer form inside', async () => {
    renderShell();
    await userEvent.click(menuButton());

    const dialog = screen.getByRole('dialog', { name: 'Navigation menu' });
    expect(dialog).toBe(drawer());
    expect(dialog).toContainElement(screen.getByTestId('drawer-sidebar'));
    expect(screen.getAllByTestId('desktop-sidebar')).toHaveLength(1);
    // The width is overridden at every breakpoint: tailwind-merge drops only the same variant.
    expect(dialog).toHaveClass('w-[18rem]', 'max-w-[calc(100vw-3rem)]', 'p-0');
    expect(dialog.className).not.toMatch(/(^|\s)w-3\/4/);
    expect(dialog.className).not.toContain('sm:max-w-sm');
    // The sidebar's own header has Close, so the Sheet's corner button is hidden.
    expect(dialog.className).toContain('[&>button]:hidden');
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('`main`\'s column is inert only while the drawer is open', async () => {
    renderShell();
    await userEvent.click(menuButton());
    expect(mainColumn()).toHaveAttribute('inert');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(drawer()).toBeNull());
    expect(mainColumn()).not.toHaveAttribute('inert');
  });

  it('Escape closes it, and focus returns to the menu button', async () => {
    renderShell();
    await userEvent.click(menuButton());
    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(() => expect(menuButton()).toHaveFocus());
  });

  it('the Close button closes it, and focus returns to the menu button', async () => {
    renderShell();
    await userEvent.click(menuButton());
    await userEvent.click(screen.getByRole('button', { name: 'Close navigation' }));

    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(() => expect(menuButton()).toHaveFocus());
  });

  it('the scrim closes it', async () => {
    renderShell();
    await userEvent.click(menuButton());
    const scrim = document.querySelector('.fixed.inset-0.z-50') as HTMLElement;
    expect(scrim).not.toBeNull();
    fireEvent.pointerDown(scrim);
    fireEvent.click(scrim);

    await waitFor(() => expect(drawer()).toBeNull());
  });

  it('following a link closes it', async () => {
    renderShell();
    await userEvent.click(menuButton());
    await userEvent.click(screen.getByRole('link', { name: 'Communities' }));

    await waitFor(() => expect(drawer()).toBeNull());
    expect(mainColumn()).not.toHaveAttribute('inert');
  });

  it('closes when the path changes by other means (browser Back)', async () => {
    const { rerender } = renderShell();
    await userEvent.click(menuButton());
    expect(drawer()).not.toBeNull();

    nav.pathname = '/documents';
    rerender(shellElement());

    await waitFor(() => expect(drawer()).toBeNull());
    expect(mainColumn()).not.toHaveAttribute('inert');
  });

  it('a dialog opened from inside it stays open with the drawer, and Escape closes only the dialog', async () => {
    renderShell();
    await userEvent.click(menuButton());
    await userEvent.click(screen.getByRole('button', { name: 'Open upgrade' }));
    expect(screen.getByRole('dialog', { name: 'Upgrade plan' })).toBeInTheDocument();
    expect(drawer()).not.toBeNull();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Upgrade plan' })).toBeNull());
    expect(drawer()).not.toBeNull();
    expect(mainColumn()).toHaveAttribute('inert');

    // A second Escape, with nothing else open, closes the drawer.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(drawer()).toBeNull());
  });

  it('on a PM portfolio page the menu button opens a real drawer, and the page is usable until then', async () => {
    nav.pathname = '/pm/dashboard/communities';
    renderShell({ withCommunity: false });
    expect(mainColumn()).not.toHaveAttribute('inert');

    await userEvent.click(menuButton());
    expect(drawer()).not.toBeNull();
    expect(screen.getByTestId('drawer-sidebar')).toBeInTheDocument();
    expect(mainColumn()).toHaveAttribute('inert');

    await userEvent.click(screen.getByRole('button', { name: 'Close navigation' }));
    await waitFor(() => expect(drawer()).toBeNull());
    expect(mainColumn()).not.toHaveAttribute('inert');
  });

  it('with no community the "Open navigation" button is there and opens the drawer', async () => {
    nav.pathname = '/select-community';
    renderShell({ withCommunity: false });

    await userEvent.click(menuButton());
    expect(drawer()).not.toBeNull();
    expect(screen.getByTestId('drawer-sidebar')).toBeInTheDocument();
  });

  describe('crossing 1280px while it is open', () => {
    it('closes it and leaves `main` usable', async () => {
      const mq = stubMatchMedia();
      renderShell();
      await userEvent.click(menuButton());
      expect(drawer()).not.toBeNull();
      expect(mainColumn()).toHaveAttribute('inert');

      mq.set(true);

      await waitFor(() => expect(drawer()).toBeNull());
      expect(mainColumn()).not.toHaveAttribute('inert');
      expect(mq.query).toHaveBeenCalledWith('(min-width: 1280px)');
    });

    it('focus goes to the collapse button, since the menu button is display:none at that width', async () => {
      const mq = stubMatchMedia();
      renderShell();
      await userEvent.click(menuButton());
      // jsdom has no Tailwind: the one rule that matters is written out, once the
      // drawer is open (the bar crossing xl is what hides the menu button).
      const style = document.createElement('style');
      style.textContent = '.xl\\:hidden { display: none; }';
      document.head.appendChild(style);
      try {
        mq.set(true);

        await waitFor(() => expect(drawer()).toBeNull());
        await waitFor(() =>
          expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveFocus(),
        );
      } finally {
        style.remove();
      }
    });

    it('a drawer opened while the viewport is already 1280px or wider closes at once', async () => {
      const mq = stubMatchMedia();
      mq.set(true);
      renderShell();
      await userEvent.click(menuButton());

      await waitFor(() => expect(drawer()).toBeNull());
      expect(mainColumn()).not.toHaveAttribute('inert');
      expect(mq.listeners.size).toBe(0);
    });

    it('subscribes only while it is open', async () => {
      const mq = stubMatchMedia();
      renderShell();
      expect(mq.listeners.size).toBe(0);

      await userEvent.click(menuButton());
      expect(mq.listeners.size).toBe(1);

      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(drawer()).toBeNull());
      expect(mq.listeners.size).toBe(0);
    });

    it('does not close it when the query turns false', async () => {
      const mq = stubMatchMedia();
      renderShell();
      await userEvent.click(menuButton());
      mq.set(false);
      expect(drawer()).not.toBeNull();
    });
  });
});

describe('AppShell: print', () => {
  it('marks the sidebar, the top bar and the drawer as chrome that does not print', async () => {
    renderShell();
    expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveAttribute('data-print-hide');
    expect(document.querySelector('header')).toHaveAttribute('data-print-hide');
    await userEvent.click(menuButton());
    expect(drawer()).toHaveAttribute('data-print-hide');
  });

  it('renders the print-only running head at the top of the content, with the community', () => {
    renderShell();
    const head = document.querySelector('#main-content [data-print-only]');
    expect(head).not.toBeNull();
    expect(head).toHaveTextContent('Sunset Condos');
  });

  it('keeps the shell and main flagged so print can let them grow', () => {
    renderShell();
    expect(document.querySelector('[data-app-shell]')).not.toBeNull();
    expect(document.querySelector('#main-content')).not.toBeNull();
  });

  it('does not print the breadcrumb trail, the billing banners or the free-access banner', () => {
    renderShell({ freeAccessExpiresAt: new Date('2027-01-01') });
    const hidden = (testId: string) => screen.getByTestId(testId).closest('[data-print-hide]');
    expect(hidden('crumbs')).not.toBeNull();
    expect(hidden('billing-banners')).not.toBeNull();
    expect(hidden('free-banner')).not.toBeNull();
  });
});
