// @vitest-environment jsdom
/**
 * The top bar. jsdom has no CSS, so every responsive behaviour is pinned as the
 * class that carries it; both the menu and collapse buttons are in the DOM and
 * the hidden one is display:none by those classes.
 */
import React, { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const nav = vi.hoisted(() => ({ pathname: '/dashboard', helpAvailable: true }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('@/components/help/help-widget-provider', () => ({ useHelpWidget: () => ({ toggle: vi.fn(), available: nav.helpAvailable }) }));
vi.mock('@/components/notifications/notification-bell', () => ({
  NotificationBell: () => <button type="button" aria-label="Notifications" />,
}));
vi.mock('@/components/layout/profile-menu', () => ({
  ProfileMenu: () => <button type="button" aria-label="Account menu" />,
}));

import { AppTopBar } from '@/components/layout/app-top-bar';
import { SidebarProvider } from '@/components/layout/sidebar-context';

function bar(props: Partial<React.ComponentProps<typeof AppTopBar>> = {}, expanded = true) {
  const menuButtonRef = createRef<HTMLButtonElement>();
  const utils = render(
    <SidebarProvider initialNav={{ expanded, closed: [] }} persist={false}>
      <AppTopBar
        userName="Pat"
        userEmail="pat@example.test"
        communityId={7}
        communityName="Sunset Condos"
        role="property_manager"
        isUnitOwner={false}
        designation={null}
        plan="professional"
        onSearchOpen={vi.fn()}
        menuButtonRef={menuButtonRef}
        {...props}
      />
    </SidebarProvider>,
  );
  return { ...utils, menuButtonRef };
}

beforeEach(() => {
  nav.pathname = '/dashboard';
});
afterEach(cleanup);

describe('AppTopBar', () => {
  it('is exactly 3.75rem, rule included', () => {
    const { container } = bar();
    const header = container.querySelector('header')!;
    expect(header).toHaveClass('h-[3.75rem]', 'border-b', 'border-edge-strong');
  });

  it('collapse button: expanded state, name flips, hidden below xl', async () => {
    bar();
    const btn = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(btn).toHaveClass('hidden', 'xl:flex');
    await userEvent.click(btn);
    const after = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(after).toHaveAttribute('aria-expanded', 'false');
  });

  it('collapse button is there with no community and on portfolio pages', () => {
    nav.pathname = '/pm/dashboard/communities';
    bar({ communityId: null, communityName: null });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });

  it('menu button: named, dialog popup, ref, 44px below md, hidden from xl; opens the drawer', async () => {
    const { menuButtonRef } = bar();
    const btn = screen.getByRole('button', { name: 'Open navigation' });
    expect(menuButtonRef.current).toBe(btn);
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).toHaveClass('size-11', 'md:size-8', 'xl:hidden');
    await userEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
  });

  it('phone name: community, "All communities" on portfolio pages, "PropertyPro" with none; not a heading', () => {
    const { unmount } = bar();
    const name = screen.getByText('Sunset Condos');
    expect(name).toHaveClass('font-display', 'md:hidden', 'truncate');
    expect(screen.queryByRole('heading')).toBeNull();
    unmount();

    nav.pathname = '/pm/dashboard/communities';
    const second = bar();
    expect(screen.getByText('All communities')).toHaveClass('md:hidden');
    second.unmount();

    nav.pathname = '/select-community';
    bar({ communityId: null, communityName: null });
    expect(screen.getByText('PropertyPro')).toHaveClass('md:hidden');
  });

  it('one search control, named as today, an icon below md; ⌘K never shrinks; placeholder truncates', () => {
    const { container } = bar();
    const search = container.querySelector('[role="search"]')!;
    const btn = screen.getByRole('button', { name: 'Search documents, residents, meetings' });
    expect(search).toContainElement(btn);
    expect(screen.getAllByRole('button', { name: /Search documents/ })).toHaveLength(1);
    expect(screen.getByText('⌘K')).toHaveClass('shrink-0');
    expect(screen.getByText('Search documents, residents, meetings...')).toHaveClass('truncate', 'hidden', 'md:block');
  });

  it('search box classes: the wrapper is flex-none below md and shrinks no further than 12rem; the button is 44px, then 32px and full width', () => {
    const { container } = bar();
    const search = container.querySelector('[role="search"]')!;
    expect(search).toHaveClass('flex-none', 'md:min-w-[12rem]', 'md:max-w-[24rem]', 'md:flex-[1_1_12rem]');
    const btn = screen.getByRole('button', { name: 'Search documents, residents, meetings' });
    expect(btn).toHaveClass('size-11', 'md:h-8', 'md:w-full');
  });

  it('Help is hidden below md', () => {
    bar();
    expect(screen.getByRole('button', { name: 'Open help' })).toHaveClass('hidden', 'md:flex');
  });

  it('has no Help button where help is unavailable (no community)', () => {
    nav.helpAvailable = false;
    try {
      bar();
      expect(screen.queryByRole('button', { name: 'Open help' })).toBeNull();
    } finally {
      nav.helpAvailable = true;
    }
  });

  it('the deadline wrapper takes no gap while the chip renders nothing', () => {
    const { container } = bar({ deadline: <span data-testid="chip" /> });
    const wrapper = screen.getByTestId('chip').parentElement!;
    expect(wrapper).toHaveClass('md:flex', 'md:empty:hidden');
    expect(container.querySelector('header')).toContainElement(wrapper);
  });

  it('deadline renders from md up, between search and Help', () => {
    const { container } = bar({ deadline: <a href="/x">Next deadline: Minutes</a> });
    const link = screen.getByRole('link', { name: 'Next deadline: Minutes' });
    expect(link.parentElement).toHaveClass('hidden', 'md:flex');
    const order = Array.from(container.querySelectorAll('[role="search"], a[href="/x"], [aria-label="Open help"]'));
    expect(order.map((n) => n.getAttribute('role') ?? n.getAttribute('href') ?? n.getAttribute('aria-label'))).toEqual([
      'search',
      '/x',
      'Open help',
    ]);
  });
});
