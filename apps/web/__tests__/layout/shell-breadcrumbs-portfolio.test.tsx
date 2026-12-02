/**
 * The shell breadcrumb on and around the PM portfolio pages.
 *
 * Communities is the portfolio home: its home crumb and the page are both
 * "Communities", which used to read "Communities › Communities". A crumb that
 * links to the page you are on is dropped, and a lone leaf hides the strip.
 *
 * Communities sends someone who manages one community straight back to it, so
 * on a community page the "Communities" crumb shows only once the user's
 * communities confirm there is more than one to choose from.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ pathname: '/pm/dashboard/communities' }));
const communities = vi.hoisted(() => ({ data: undefined as { id: number; role: string }[] | undefined, enabled: [] as boolean[] }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('@/hooks/use-user-communities', () => ({
  useUserCommunities: (options: { enabled?: boolean } = {}) => {
    communities.enabled.push(options.enabled ?? true);
    return { data: communities.data };
  },
}));

import { ShellBreadcrumbs } from '../../src/components/layout/shell-breadcrumbs';
import { PageAsOf, PageAsOfProvider } from '../../src/components/layout/page-as-of';
import { PAGE_GUTTER_X, PAGE_MAX_WIDTH } from '../../src/components/layout/page-container';

const SUNSET = { id: 7, name: 'Sunset Towers' };

beforeEach(() => {
  communities.data = [
    { id: 7, role: 'property_manager' },
    { id: 8, role: 'root_manager' },
  ];
  communities.enabled = [];
});

afterEach(cleanup);

describe('ShellBreadcrumbs on the PM portfolio', () => {
  it('shows no strip on Communities itself', () => {
    nav.pathname = '/pm/dashboard/communities';
    render(<ShellBreadcrumbs role="property_manager" community={null} features={null} />);

    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
  });

  it('links back to Communities from Reports', () => {
    nav.pathname = '/pm/reports';
    render(<ShellBreadcrumbs role="property_manager" community={null} features={null} />);

    const strip = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(strip).toHaveTextContent(/Communities.*Reports/);
    expect(screen.getByRole('link', { name: 'Communities' })).toHaveAttribute(
      'href',
      '/pm/dashboard/communities',
    );
    expect(screen.getAllByText('Communities')).toHaveLength(1);
  });
});

describe('ShellBreadcrumbs on a community page', () => {
  it('keeps the Communities crumb for someone who manages several', () => {
    nav.pathname = '/documents';
    render(<ShellBreadcrumbs role="property_manager" community={SUNSET} features={null} />);

    expect(screen.getByRole('link', { name: 'Communities' })).toHaveAttribute(
      'href',
      '/pm/dashboard/communities',
    );
  });

  it('drops it for someone who manages only this one, so it cannot bounce back', () => {
    communities.data = [
      { id: 7, role: 'root_manager' },
      { id: 9, role: 'resident' },
    ];
    nav.pathname = '/documents';
    render(<ShellBreadcrumbs role="root_manager" community={SUNSET} features={null} />);

    expect(screen.queryByRole('link', { name: 'Communities' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sunset Towers' })).toHaveAttribute(
      'href',
      '/dashboard?communityId=7',
    );
  });

  it('counts communities, not role rows', () => {
    communities.data = [
      { id: 7, role: 'root_manager' },
      { id: 7, role: 'property_manager' },
    ];
    nav.pathname = '/documents';
    render(<ShellBreadcrumbs role="root_manager" community={SUNSET} features={null} />);

    expect(screen.queryByRole('link', { name: 'Communities' })).toBeNull();
  });

  it('holds it back until the list has loaded', () => {
    communities.data = undefined;
    nav.pathname = '/documents';
    render(<ShellBreadcrumbs role="property_manager" community={SUNSET} features={null} />);

    expect(screen.queryByRole('link', { name: 'Communities' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sunset Towers' })).toBeInTheDocument();
  });

  it('does not ask for the list for a resident', () => {
    nav.pathname = '/documents';
    render(<ShellBreadcrumbs role="resident" community={SUNSET} features={null} />);

    expect(communities.enabled.every((e) => e === false)).toBe(true);
    expect(screen.queryByRole('link', { name: 'Communities' })).toBeNull();
  });
});

describe('ShellBreadcrumbs running head', () => {
  const AT = new Date('2026-11-30T14:41:00Z'); // 9:41 AM in New York
  const NY_SUNSET = { ...SUNSET, timezone: 'America/New_York' };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T20:00:00Z'));
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'America/New_York',
    } as Intl.ResolvedDateTimeFormatOptions);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function renderStrip(
    path: string,
    at: Date | null,
    community: { id: number; name: string; timezone?: string } | null = NY_SUNSET,
  ) {
    nav.pathname = path;
    return render(
      <PageAsOfProvider>
        <ShellBreadcrumbs role="resident" community={community} features={null} />
        <PageAsOf at={at} />
      </PageAsOfProvider>,
    );
  }

  it('shows a trail with no stamp when the page supplies none', () => {
    renderStrip('/documents', null);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.queryByText(/As of/)).toBeNull();
  });

  it('shows the stamp beside the trail', () => {
    renderStrip('/documents', AT);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.getAllByText('As of Nov 30, 9:41 AM')).toHaveLength(2); // short and full read alike on another day
  });

  it('shows a stamp-only strip where there is no trail', () => {
    renderStrip('/pm/dashboard/communities', AT);
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(screen.getAllByText('As of Nov 30, 9:41 AM')).toHaveLength(2); // short and full read alike on another day
  });

  it('shows no strip with neither a trail nor a stamp', () => {
    const { container } = renderStrip('/pm/dashboard/communities', null);
    expect(container).toBeEmptyDOMElement();
  });

  it('stays hidden on /select-community and /welcome even with a stamp', () => {
    for (const path of ['/select-community', '/welcome']) {
      const { container, unmount } = renderStrip(path, AT);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('has no stamp without a community time zone', () => {
    renderStrip('/documents', AT, SUNSET);
    expect(screen.queryByText(/As of/)).toBeNull();
    cleanup();
    renderStrip('/pm/reports', AT, null);
    expect(screen.queryByText(/As of/)).toBeNull();
  });

  it('names the community zone when the viewer is elsewhere', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'America/Los_Angeles',
    } as Intl.ResolvedDateTimeFormatOptions);
    renderStrip('/documents', AT);
    expect(screen.getAllByText('As of Nov 30, 9:41 AM EST')).toHaveLength(2);
  });

  it('uses the short wording below md and the full wording from md up', () => {
    vi.setSystemTime(new Date('2026-11-30T20:00:00Z'));
    renderStrip('/documents', AT);
    expect(screen.getByText('As of 9:41 AM')).toHaveClass('md:hidden');
    expect(screen.getByText('As of Nov 30, 9:41 AM')).toHaveClass('hidden', 'md:inline');
  });

  it('clears the stamp when the page value goes bad', () => {
    const view = renderStrip('/documents', AT);
    expect(screen.getAllByText('As of Nov 30, 9:41 AM')).toHaveLength(2); // short and full read alike on another day
    act(() => {
      view.rerender(
        <PageAsOfProvider>
          <ShellBreadcrumbs role="resident" community={NY_SUNSET} features={null} />
          <PageAsOf at={undefined} />
        </PageAsOfProvider>,
      );
    });
    expect(screen.queryByText(/As of/)).toBeNull();
  });

  it('lines the stamp up with the page: gutter and max width on one centred element', () => {
    renderStrip('/documents', AT);
    const inner = screen.getByRole('navigation', { name: 'Breadcrumb' }).parentElement!;
    for (const cls of [...PAGE_GUTTER_X.split(' '), ...PAGE_MAX_WIDTH.split(' '), 'mx-auto', 'w-full']) {
      expect(inner).toHaveClass(cls);
    }
    expect(inner.parentElement).toHaveClass('border-b', 'bg-surface-page');
    expect(inner.parentElement).not.toHaveClass('mx-auto');
  });

  it('renders the time in a <time> element with the instant', () => {
    renderStrip('/documents', AT);
    for (const el of screen.getAllByText('As of Nov 30, 9:41 AM')) {
      expect(el.tagName).toBe('TIME');
      expect(el).toHaveAttribute('datetime', AT.toISOString());
    }
  });

  it('renders no stamp, and keeps the trail, for an invalid time zone', () => {
    renderStrip('/documents', AT, { ...SUNSET, timezone: 'Mars/Phobos' });
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.queryByText(/As of/)).toBeNull();
  });

  it('renders no stamp for an invalid viewer zone', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Mars/Phobos',
    } as Intl.ResolvedDateTimeFormatOptions);
    renderStrip('/documents', AT);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.queryByText(/As of/)).toBeNull();
  });
});
