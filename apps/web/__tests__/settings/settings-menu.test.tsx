// @vitest-environment jsdom
/**
 * SettingsMenu: in-page highlight follows scroll position inside the shell's
 * <main> (carried from SettingsNav). jsdom has no layout, so the geometry is
 * stubbed: <main> is 800px tall and the three sections start at 0, 300 and 600.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsMenu } from '@/components/settings/settings-menu';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

const GROUPS: SettingsMenuGroup[] = [
  {
    label: 'Personal',
    items: [
      { id: 'account', label: 'Account', href: '/settings/account?communityId=7', section: false },
      { id: 'notifications', label: 'Notifications', href: '/settings?communityId=7#notifications', section: true },
      { id: 'display', label: 'Display', href: '/settings?communityId=7#display', section: true },
    ],
  },
  {
    label: 'Community',
    items: [{ id: 'billing', label: 'Billing', href: '/settings/billing?communityId=7', section: false }],
  },
];

function renderInShell({ scrollHeight }: { scrollHeight: number }) {
  const tops: Record<string, number> = { notifications: 0, display: 300 };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const top = tops[this.id] ?? 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON() {} } as DOMRect;
  });
  const result = render(
    <main>
      <SettingsMenu groups={GROUPS} inPage />
      {Object.keys(tops).map((id) => (
        <section key={id} id={id}>
          <h2>{id}</h2>
        </section>
      ))}
    </main>,
  );
  const main = result.container.querySelector('main')!;
  Object.defineProperty(main, 'clientHeight', { configurable: true, value: 800 });
  Object.defineProperty(main, 'scrollHeight', { configurable: true, value: scrollHeight });
  return { main };
}

const current = () =>
  screen.getByRole('navigation', { name: 'Settings' }).querySelector('[aria-current]')?.textContent;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SettingsMenu focus ring', () => {
  it('items use an inset ring so the scroll container cannot clip it', () => {
    render(<SettingsMenu groups={GROUPS} inPage />);
    for (const name of ['Account', 'Notifications', 'Billing']) {
      expect(screen.getByRole('link', { name }).className).toContain('focus-visible:ring-inset');
    }
  });
});

describe('SettingsMenu in page', () => {
  it('highlights the first section on a page too short to scroll', async () => {
    const { main } = renderInShell({ scrollHeight: 800 });
    fireEvent.scroll(main);
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(current()).toBe('Notifications');
  });

  it('highlights the last section on screen once a long page is scrolled to the bottom', async () => {
    const { main } = renderInShell({ scrollHeight: 2000 });
    Object.defineProperty(main, 'scrollTop', { configurable: true, value: 1200 });
    fireEvent.scroll(main);
    await waitFor(() => expect(current()).toBe('Display'));
  });

  it('leaves a Cmd-click to the browser', () => {
    renderInShell({ scrollHeight: 2000 });
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const link = screen.getByRole('link', { name: 'Display' });
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(fireEvent.click(link)).toBe(false);
  });

  it('uses aria-current="location" and links a non-section item plainly', () => {
    renderInShell({ scrollHeight: 800 });
    expect(screen.getByRole('link', { name: 'Notifications' }).getAttribute('aria-current')).toBe('location');
    const account = screen.getByRole('link', { name: 'Account' });
    expect(account.getAttribute('href')).toBe('/settings/account?communityId=7');
    HTMLElement.prototype.scrollIntoView = vi.fn();
    expect(fireEvent.click(account)).toBe(true);
  });
});

describe('SettingsMenu on a sub-page', () => {
  it('marks current as aria-current="page" and every item links to its href', () => {
    render(<SettingsMenu groups={GROUPS} current="billing" />);
    const billing = screen.getByRole('link', { name: 'Billing' });
    expect(billing.getAttribute('aria-current')).toBe('page');
    expect(billing.getAttribute('href')).toBe('/settings/billing?communityId=7');
    expect(screen.getByRole('link', { name: 'Notifications' }).getAttribute('href')).toBe(
      '/settings?communityId=7#notifications',
    );
    expect(screen.getAllByRole('link').filter((a) => a.hasAttribute('aria-current'))).toHaveLength(1);
  });

  it('marks nothing current when the page is not in the menu', () => {
    render(<SettingsMenu groups={GROUPS} />);
    expect(screen.queryAllByRole('link').some((a) => a.hasAttribute('aria-current'))).toBe(false);
  });
});
