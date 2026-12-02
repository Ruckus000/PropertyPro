// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { SidebarProvider, useSidebar } from '@/components/layout/sidebar-context';
import { NAV_COOKIE, parseNavCookie, type NavState } from '@/components/layout/nav-cookie';

function Probe() {
  const { expanded, toggleExpanded, isGroupClosed, toggleGroup } = useSidebar();
  return (
    <div>
      <span data-testid="state">
        {expanded ? 'expanded' : 'collapsed'}|{isGroupClosed('Community') ? 'closed' : 'open'}
      </span>
      <button onClick={toggleExpanded}>toggle</button>
      <button onClick={() => toggleGroup('Community')}>group</button>
    </div>
  );
}

function savedCookie(): NavState | null {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${NAV_COOKIE}=`));
  return match ? parseNavCookie(match.slice(NAV_COOKIE.length + 1)) : null;
}
function clearCookie() {
  document.cookie = `${NAV_COOKIE}=; Path=/; Max-Age=0`;
}

beforeEach(() => {
  clearCookie();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SidebarProvider and the pp_nav cookie', () => {
  it('rewrites the cookie on every hard load (mount)', () => {
    render(<SidebarProvider initialNav={{ expanded: false, closed: ['Admin'] }}><Probe /></SidebarProvider>);
    expect(savedCookie()).toEqual({ expanded: false, closed: ['Admin'] });
  });

  it('writes on every change', () => {
    render(<SidebarProvider initialNav={{ expanded: true, closed: [] }}><Probe /></SidebarProvider>);
    act(() => screen.getByText('toggle').click());
    act(() => screen.getByText('group').click());
    expect(savedCookie()).toEqual({ expanded: false, closed: ['Community'] });
  });

  it('persist={false} never writes the cookie and leaves a saved choice alone', () => {
    document.cookie = 'pp_nav=' + encodeURIComponent(JSON.stringify({ expanded: false, closed: ['X'] }));
    render(<SidebarProvider persist={false}><Probe /></SidebarProvider>);
    act(() => screen.getByText('toggle').click());
    expect(savedCookie()).toEqual({ expanded: false, closed: ['X'] });
  });

  it('persist={false} neither migrates nor removes the old keys, and sets no cookie', () => {
    window.localStorage.setItem('propertypro.nav-expanded', 'false');
    render(<SidebarProvider persist={false} initialNav={null}><Probe /></SidebarProvider>);
    act(() => screen.getByText('toggle').click());
    expect(window.localStorage.getItem('propertypro.nav-expanded')).toBe('false');
    expect(savedCookie()).toBeNull();
    expect(document.cookie).not.toContain(NAV_COOKIE);
  });

  it('migrates the two old keys once when there is no cookie, then removes them', () => {
    window.localStorage.setItem('propertypro.nav-expanded', 'false');
    window.localStorage.setItem('propertypro.nav-sections', JSON.stringify({ Community: false, Admin: true }));
    render(<SidebarProvider initialNav={null}><Probe /></SidebarProvider>);
    expect(screen.getByTestId('state').textContent).toBe('collapsed|closed');
    expect(savedCookie()).toEqual({ expanded: false, closed: ['Community'] });
    expect(window.localStorage.getItem('propertypro.nav-expanded')).toBeNull();
    expect(window.localStorage.getItem('propertypro.nav-sections')).toBeNull();
  });

  it('ignores the old keys and leaves them when the cookie exists', () => {
    window.localStorage.setItem('propertypro.nav-expanded', 'false');
    render(<SidebarProvider initialNav={{ expanded: true, closed: [] }}><Probe /></SidebarProvider>);
    expect(screen.getByTestId('state').textContent).toBe('expanded|open');
    expect(window.localStorage.getItem('propertypro.nav-expanded')).toBe('false');
  });

  it('survives a browser whose localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => render(<SidebarProvider initialNav={null}><Probe /></SidebarProvider>)).not.toThrow();
    expect(screen.getByTestId('state').textContent).toBe('expanded|open');
  });

  it('a hostile value renders expanded, nothing folded, and does not throw', () => {
    for (const raw of ['%E0%A4%A', '{"expanded":', 'a'.repeat(5000), '[]', '{"expanded":1}']) {
      cleanup();
      const initialNav = parseNavCookie(raw);
      expect(initialNav).toBeNull();
      render(<SidebarProvider initialNav={initialNav}><Probe /></SidebarProvider>);
      expect(screen.getByTestId('state').textContent).toBe('expanded|open');
    }
  });

  it.each<[string, NavState]>([
    ['expanded', { expanded: true, closed: [] }],
    ['collapsed', { expanded: false, closed: ['Community'] }],
  ])('first client render equals the server render (%s)', async (_n, nav) => {
    const tree = (
      <SidebarProvider initialNav={nav}>
        <Probe />
      </SidebarProvider>
    );
    // The server has no window; hide it so the provider cannot lean on one.
    const realWindow = globalThis.window;
    let html: string;
    try {
      // @ts-expect-error simulating a server
      delete globalThis.window;
      expect(typeof window).toBe('undefined');
      html = renderToString(tree);
    } finally {
      globalThis.window = realWindow;
    }
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { hydrateRoot } = await import('react-dom/client');
    await act(async () => {
      hydrateRoot(container, tree);
    });
    expect(errors).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="state"]')!.textContent).toBe(
      nav.expanded ? 'expanded|open' : 'collapsed|closed',
    );
    container.remove();
  });
});
