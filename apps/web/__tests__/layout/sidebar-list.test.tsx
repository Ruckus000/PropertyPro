/**
 * The sidebar's list as it renders: structure, names, folding, keyboard and the
 * rows that open a dialog instead of navigating. jsdom cannot see CSS, so the
 * looks that depend on the form (rail, full, drawer) are pinned as the classes
 * and attributes that carry them; `__tests__/styles/nav-variants.test.ts` pins
 * what those variants compile to.
 */
import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderSidebar } from './fixtures/sidebar-test-kit';

const nav = vi.hoisted(() => ({ pathname: '/dashboard' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-user-communities', () => ({ useUserCommunities: () => ({ data: undefined }) }));
const prefetch = vi.hoisted(() => ({ prefetchNavData: vi.fn() }));
vi.mock('@/components/layout/nav-prefetch', () => prefetch);
// The portfolio list's Templates row needs the plan's answer; here it has it.
vi.mock('@/hooks/use-portfolio-templates', () => ({ usePortfolioTemplates: () => ({ isSuccess: true }) }));
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 2, missingRecords: 0 }),
}));
vi.mock('@/components/billing/upgrade-dialog', () => ({
  UpgradeDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="upgrade-dialog" /> : null),
}));
vi.mock('@/components/layout/community-picker-dialog', () => ({
  CommunityPickerDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="community-picker" /> : null),
}));

beforeEach(() => {
  nav.pathname = '/dashboard';
});

const rowEls = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-nav-row]'));

describe('prefetch', () => {
  beforeEach(() => prefetch.prefetchNavData.mockClear());

  it('hovering or focusing a link row prefetches its href, for this community', async () => {
    renderSidebar();
    const link = screen.getByRole('link', { name: 'Documents' });
    await userEvent.hover(link);
    expect(prefetch.prefetchNavData).toHaveBeenCalledWith(expect.anything(), link.getAttribute('href'), 7);

    prefetch.prefetchNavData.mockClear();
    const meetings = screen.getByRole('link', { name: 'Meetings' });
    fireEvent.focus(meetings);
    expect(prefetch.prefetchNavData).toHaveBeenCalledWith(expect.anything(), meetings.getAttribute('href'), 7);
  });

  it('a plan-locked row does not prefetch', async () => {
    renderSidebar({ plan: 'essentials', communityType: 'apartment' });
    const locked = screen.getByRole('button', { name: 'Leases, included in a higher plan' });
    await userEvent.hover(locked);
    fireEvent.focus(locked);
    expect(prefetch.prefetchNavData).not.toHaveBeenCalled();
  });
});

describe('structure', () => {
  it('a group heading has no extra line height (the list is measured against it)', () => {
    const { container } = renderSidebar();
    const heading = container.querySelector('nav button[aria-expanded]')!;
    expect(heading).toHaveClass('leading-none');
  });

  it('is one navigation named "Main navigation", with one list per group', () => {
    const { container } = renderSidebar();
    expect(screen.getAllByRole('navigation', { name: 'Main navigation' })).toHaveLength(1);
    const headings = container.querySelectorAll('nav button[aria-expanded]');
    // The first group (Dashboard) has no heading; every other group has one.
    expect(container.querySelectorAll('nav ul')).toHaveLength(headings.length + 1);
    expect(headings.length).toBeGreaterThan(1);
    for (const h of headings) expect(h).toHaveAttribute('aria-expanded', 'true');
  });

  it('marks the selected row with aria-current="page" and no other', () => {
    nav.pathname = '/communities/7/documents';
    const { container } = renderSidebar();
    const current = container.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(screen.getByRole('link', { name: 'Documents' }));
  });

  it('the scroller is positioned and keeps the native scrollbar', () => {
    const { container } = renderSidebar();
    const scroller = container.querySelector('nav')!;
    expect(scroller).toHaveClass('relative', 'overflow-y-auto');
    expect(scroller.style.scrollbarWidth).toBe('');
  });

  it('reflects the form and the saved choice on its root', () => {
    const { container } = renderSidebar({ form: 'rail' }, );
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-form', 'rail');
    expect(root).toHaveAttribute('data-expanded', 'true');
  });

  it('defaults to the auto form and follows a collapsed choice', () => {
    const { container } = renderSidebar({ initialNav: { expanded: false, closed: [] } });
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-form', 'auto');
    expect(root).toHaveAttribute('data-expanded', 'false');
  });
});

describe('folding', () => {
  it('a folded group hides its rows in the full form only, and keeps the selected one', () => {
    nav.pathname = '/communities/7/documents';
    renderSidebar({ initialNav: { expanded: true, closed: ['Community'] } });
    expect(screen.getByRole('button', { name: 'Community' })).toHaveAttribute('aria-expanded', 'false');
    const meetings = screen.getByRole('link', { name: 'Meetings' }).closest('li')!;
    const documents = screen.getByRole('link', { name: 'Documents' }).closest('li')!;
    expect(meetings).toHaveClass('nav-full:hidden');
    // Never hidden unconditionally: the rail has no heading to unfold it with.
    expect(meetings.className.split(/\s+/)).not.toContain('hidden');
    expect(documents.className).not.toContain('hidden');
  });

  it('clicking a heading folds and unfolds', async () => {
    const user = userEvent.setup();
    renderSidebar();
    const heading = screen.getByRole('button', { name: 'Community' });
    await user.click(heading);
    expect(heading).toHaveAttribute('aria-expanded', 'false');
    await user.click(heading);
    expect(heading).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('names and looks by form', () => {
  it('a row with a count is named once, with the count in words', () => {
    renderSidebar({ form: 'rail' });
    const link = screen.getByRole('link', { name: 'Directory, 2 pending join requests' });
    // The visible figure and the rail's dot are for the eyes only.
    expect(within(link).getByText('2')).toHaveAttribute('aria-hidden', 'true');
    expect(within(link).getByText('Directory')).toHaveClass('nav-rail:sr-only');
  });

  it('a plan-locked row is a button named with its lock, and shows Pro only outside the rail', () => {
    renderSidebar({ form: 'rail', plan: 'essentials', communityType: 'apartment' });
    const locked = screen.getByRole('button', { name: 'Leases, included in a higher plan' });
    expect(locked).toHaveAttribute('aria-haspopup', 'dialog');
    const pill = within(locked).getByText('Pro');
    expect(pill.parentElement).toHaveClass('nav-rail:hidden');
    expect(pill.parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('counts are a figure in the full form and a dot in the rail', () => {
    renderSidebar();
    const link = screen.getByRole('link', { name: /Directory/ });
    expect(within(link).getByText('2')).toHaveClass('nav-rail:hidden', 'tabular-nums');
    const dot = link.querySelector('span.rounded-full')!;
    expect(dot).toHaveClass('hidden', 'nav-rail:block');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
  });

  it('group headings become hairlines in the rail', () => {
    const { container } = renderSidebar();
    expect(screen.getByRole('button', { name: 'Community' })).toHaveClass('nav-rail:hidden');
    const hairline = container.querySelector('nav div.h-px')!;
    expect(hairline).toHaveClass('hidden', 'nav-rail:block');
    expect(hairline).toHaveAttribute('aria-hidden', 'true');
  });

  it('rows are 2rem, and 2.75rem in the drawer', () => {
    const { container, unmount } = renderSidebar();
    expect(rowEls(container).every((r) => r.classList.contains('h-8'))).toBe(true);
    unmount();
    const drawer = renderSidebar({ form: 'drawer' });
    expect(rowEls(drawer.container).every((r) => r.classList.contains('h-11'))).toBe(true);
  });

  it('the selected row carries the ink place mark and the semibold label', () => {
    nav.pathname = '/communities/7/documents';
    renderSidebar();
    const row = screen.getByRole('link', { name: 'Documents' });
    expect(row).toHaveClass('font-semibold', 'text-content');
    expect(row.firstElementChild).toHaveClass('bg-surface-inverse', 'text-content-inverse');
    expect(screen.getByRole('link', { name: 'Meetings' }).firstElementChild).not.toHaveClass('bg-surface-inverse');
  });
});

describe('keyboard', () => {
  it('every row is a tab stop', () => {
    const { container } = renderSidebar({ plan: 'essentials' });
    const rows = rowEls(container);
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) expect(r.tabIndex).toBe(0);
  });

  it('ArrowDown and ArrowUp move focus between rows, wrapping at the ends', async () => {
    const user = userEvent.setup();
    const { container } = renderSidebar();
    const rows = rowEls(container);
    rows[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(rows[1]).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowUp}');
    expect(rows[1]).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(rows[rows.length - 1]).toHaveFocus();
  });

  it('arrow keys do nothing outside this sidebar', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    renderSidebar();
    outside.focus();
    fireEvent.keyDown(outside, { key: 'ArrowDown' });
    expect(outside).toHaveFocus();
    outside.remove();
  });
});

describe('rows that open a dialog', () => {
  it('a plan-locked row opens the upgrade dialog and does not navigate', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ plan: 'essentials', communityType: 'apartment', onNavigate });
    await user.click(screen.getByRole('button', { name: 'Leases, included in a higher plan' }));
    expect(screen.getByTestId('upgrade-dialog')).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('a row with no community in scope opens the picker and does not navigate', async () => {
    nav.pathname = '/select-community';
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ communityId: null, communityName: null, communityType: undefined, role: null, features: null, plan: null, onNavigate });
    const row = screen.getByRole('button', { name: 'Documents' });
    expect(row).toHaveAttribute('aria-haspopup', 'dialog');
    await user.click(row);
    expect(screen.getByTestId('community-picker')).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('a link calls onNavigate', () => {
    const onNavigate = vi.fn();
    renderSidebar({ onNavigate });
    const link = screen.getByRole('link', { name: 'Documents' });
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});

describe('portfolio pages', () => {
  it('list Communities, Reports and Templates with no group headings', () => {
    nav.pathname = '/pm/dashboard/communities';
    const { container } = renderSidebar({ communityId: null, communityName: null, role: 'property_manager' });
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Communities', 'Reports', 'Templates']);
    expect(container.querySelectorAll('nav button[aria-expanded]')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Communities' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('drawer', () => {
  it('shows a Close button that calls onClose, and the top slot between header and list', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ form: 'drawer', onClose, top: <p data-testid="top">Next deadline</p> });
    const close = screen.getByRole('button', { name: 'Close navigation' });
    await user.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    const top = screen.getByTestId('top');
    const list = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(close.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no Close button outside the drawer', () => {
    renderSidebar({ onClose: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Close navigation' })).toBeNull();
  });
});
