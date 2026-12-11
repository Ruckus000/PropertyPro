/**
 * The three demo pages sit in the shared BareFrame (page-anatomy spec §10):
 * the demo community's name in the brand bar, one `<main>`, no card wrapper.
 * Upgrade tiles use the ink selected look; errors carry an icon and a word;
 * provisioning steps carry a glyph and a word.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { ReactElement } from 'react';

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  personaUsers: [] as { email: string }[],
  stripeSession: null as unknown,
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@propertypro/db/unsafe', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'innerJoin', 'where']) chain[m] = () => chain;
  chain.limit = () => Promise.resolve(state.rows);
  return { createUnscopedClient: () => chain };
});
vi.mock('@propertypro/db', () => ({
  demoInstances: new Proxy({}, { get: (_t, k) => String(k) }),
  communities: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock('@propertypro/db/filters', () => ({
  eq: () => null,
  and: () => null,
  isNull: () => null,
}));
vi.mock('@/lib/api/branding', () => ({ getBrandingForCommunity: async () => null }));
vi.mock('@/lib/branding/branding-image-url', () => ({
  resolveBrandingImageUrl: async () => null,
}));
vi.mock('@/lib/services/demo-conversion', () => ({
  findDemoTestPersonaUsers: async () => state.personaUsers,
}));
vi.mock('@/lib/services/stripe-service', () => ({
  retrieveCheckoutSession: async () => state.stripeSession,
}));
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}));
vi.mock('@/hooks/use-demo-self-service-upgrade', () => ({
  useDemoSelfServiceUpgrade: () => ({ mutate: mutateMock, isPending: false }),
}));
const mutateMock = vi.fn();

import DemoLandingPage from '../../src/app/demo/[slug]/page';
import ConvertedPage from '../../src/app/demo/[slug]/converted/page';
import { PollingClient } from '../../src/app/demo/[slug]/converted/polling-client';
import { ApiRequestError } from '../../src/lib/api/request-json';
import { UpgradeForm } from '../../src/app/demo/[slug]/upgrade/upgrade-form';

const landingRow = {
  id: 1,
  slug: 'sunset',
  prospectName: 'Pat Prospect',
  theme: {},
  seededCommunityId: 7,
  communityName: 'Sunset Condos',
  communityType: 'condo_718',
  demoExpiresAt: null,
  isDemo: true,
  communityDeletedAt: null,
};

async function renderAsync(el: Promise<ReactElement>) {
  return render(await el);
}

describe('demo landing in BareFrame', () => {
  beforeEach(() => {
    state.rows = [landingRow];
    state.personaUsers = [];
  });

  it('names the community in the brand bar and opens with the demo h1', async () => {
    const { container } = await renderAsync(
      DemoLandingPage({ params: Promise.resolve({ slug: 'sunset' }) }),
    );
    const header = container.querySelector('header');
    expect(header?.textContent).toContain('Sunset Condos');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your interactive demo');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('main')?.id).toBe('main-content');
  });

  it('has no card wrapper and no arbitrary var() or hard-coded radius classes', async () => {
    const { container } = await renderAsync(
      DemoLandingPage({ params: Promise.resolve({ slug: 'sunset' }) }),
    );
    expect(container.querySelector('[class*="rounded-[10px]"]')).toBeNull();
    expect(container.querySelector('[class*="[var(--"]')).toBeNull();
    expect(container.querySelector('main [class*="p-8"]')).toBeNull();
  });

  it('keeps every entry button text and form wiring', async () => {
    state.personaUsers = [{ email: 'x' }];
    const { container } = await renderAsync(
      DemoLandingPage({ params: Promise.resolve({ slug: 'sunset' }) }),
    );
    expect(screen.getByRole('button', { name: 'Enter as Board Member' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Enter as Resident' })).toBeDefined();
    const roles = Array.from(container.querySelectorAll('input[name="role"]')).map(
      (i) => (i as HTMLInputElement).value,
    );
    expect(roles).toEqual(['board', 'resident']);
    expect(container.querySelector('form')?.getAttribute('action')).toBe(
      '/api/v1/demo/sunset/enter',
    );
    expect(screen.getByText('Demo prepared for').textContent).toContain('Pat Prospect');
  });
});

describe('UpgradeForm tiles and errors', () => {
  const plans = [
    { id: 'starter', label: 'Starter', monthlyPriceUsd: 49, description: 'Small' },
    { id: 'pro', label: 'Pro', monthlyPriceUsd: 99, description: 'Large' },
  ];
  function renderForm() {
    return render(
      <UpgradeForm slug="s" communityName="Sunset" communityType={'condo_718' as never} plans={plans} />,
    );
  }

  it('selected tile uses the ink look, never coral, and says Selected', () => {
    renderForm();
    const tile = screen.getByRole('button', { name: /Starter/ });
    expect(tile.className).not.toMatch(/interactive/);
    expect(tile.className).toMatch(/border-edge/);
    fireEvent.click(tile);
    const selected = screen.getByRole('button', { name: /Starter/ });
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    for (const c of ['bg-surface-muted', 'border-content', 'ring-1', 'ring-content']) {
      expect(selected.className.split(/\s+/)).toContain(c);
    }
    expect(selected.className).not.toMatch(/interactive/);
    expect(selected.textContent).toContain('Selected');
    expect(screen.getByRole('button', { name: /Pro/ }).textContent).not.toContain('Selected');
  });

  it('errors show an icon, a word and the server message', () => {
    renderForm();
    fireEvent.click(screen.getByText('Starter'));
    fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByText('Start Checkout'));
    const { onError } = mutateMock.mock.calls.at(-1)![1];
    act(() => onError(new ApiRequestError('This demo has expired', { status: 410 })));
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('svg')).not.toBeNull();
    expect(alert.textContent).toContain('Error');
    expect(alert.textContent).toContain('This demo has expired');
  });
});

describe('converted steps and frame', () => {
  it('polling client shows glyph words for each provisioning step', () => {
    render(<PollingClient />);
    expect(screen.getByRole('status').textContent).toContain('usually takes a few seconds');
    expect(screen.getByRole('status').querySelector('li')).toBeNull();
    expect(screen.getByText('Checkout complete')).toBeDefined();
    expect(screen.getByText('Done')).toBeDefined();
    expect(screen.getByText('In progress')).toBeDefined();
    expect(screen.getByText('Not started')).toBeDefined();
    expect(document.querySelector('[class*="[var(--"]')).toBeNull();
  });

  it('completed page sits under the community brand bar with glyph-worded next steps', async () => {
    state.rows = [
      { ...landingRow, isDemo: false },
    ];
    state.stripeSession = null;
    const { container } = await renderAsync(
      ConvertedPage({ params: Promise.resolve({ slug: 'sunset' }), searchParams: Promise.resolve({}) }),
    );
    expect(container.querySelector('header')?.textContent).toContain('Sunset Condos');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('[class*="[var(--"]')).toBeNull();
    expect(container.querySelector('[class*="text-white"]')).toBeNull();
  });
});

describe('polling timeout', () => {
  it('drops the step list after 60s and keeps the copy', () => {
    vi.useFakeTimers();
    try {
      render(<PollingClient />);
      act(() => {
        vi.advanceTimersByTime(65_000);
      });
      expect(screen.getByText('This is taking longer than expected')).toBeDefined();
      expect(document.querySelector('li')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
