/**
 * Settings → Payments: the server gate (who sees what) and the frame it renders.
 * Connection and fee-policy bodies are mocked; they have their own tests.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ membership: vi.fn(), context: vi.fn() }));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: async () => 'u1',
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: h.membership,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: h.context,
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/settings/settings-menu', () => ({ settingsMenuFor: () => [
    { label: 'Community', items: [{ id: 'payments', label: 'Payments', href: '/settings/payments?communityId=42', section: false }] },
  ] }));
vi.mock('@/components/finance/connect-status', () => ({ ConnectStatus: () => <div>connect-body</div> }));
vi.mock('@/components/finance/fee-policy-settings', () => ({ FeePolicySettings: () => <div>fee-body</div> }));

import PaymentSettingsRoute from '../../src/app/(authenticated)/settings/payments/page';

async function renderRoute() {
  const ui = await PaymentSettingsRoute({ searchParams: Promise.resolve({}) });
  return render(ui as React.ReactElement);
}

const manager = (over: Record<string, unknown> = {}) => ({
  isAdmin: true,
  role: 'root_manager',
  communityType: 'condo_718',
  subscriptionPlan: 'professional',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.context.mockReturnValue({ communityId: 42 });
});

describe('settings/payments page gate', () => {
  it('names the missing communityId without a community, and checks no membership', async () => {
    h.context.mockReturnValue({ communityId: null });
    await renderRoute();
    expect(h.membership).not.toHaveBeenCalled();
    expect(screen.getByText(/Provide a communityId/)).toBeDefined();
  });

  it('tells a non-manager the page is for managers, with no sections', async () => {
    h.membership.mockResolvedValue(manager({ isAdmin: false, role: 'resident' }));
    await renderRoute();
    expect(screen.getByText("Payment settings are for this community's managers.")).toBeDefined();
    expect(screen.queryByText('connect-body')).toBeNull();
    expect(screen.queryByText('fee-body')).toBeNull();
    // Payments is not in a non-manager's menu, so no item is marked current.
    expect(document.querySelector('nav[aria-label="Settings"] [aria-current]')).toBeNull();
  });

  it('offers the root manager Upgrade now when finance is not on the plan', async () => {
    h.membership.mockResolvedValue(manager({ communityType: 'hoa_720', subscriptionPlan: 'essentials' }));
    await renderRoute();
    const link = screen.getByRole('link', { name: 'Upgrade now' });
    expect(link.getAttribute('href')).toBe('/settings/billing/change-plan?communityId=42');
    // In a named section's footer, as the filled primary, not floating in the body.
    expect(link.closest('section')).toHaveAccessibleName('Online payments');
    expect(link.closest('div[class*="border-t"]')).not.toBeNull();
    expect(link.className).toMatch(/bg-interactive/);
    expect(link.className).toMatch(/md:h-7/);
    expect(screen.queryByText('connect-body')).toBeNull();
  });

  it('tells a non-manager the managers-only sentence even when finance is off the plan (gate order)', async () => {
    h.membership.mockResolvedValue(
      manager({ isAdmin: false, role: 'resident', communityType: 'hoa_720', subscriptionPlan: 'essentials' }),
    );
    await renderRoute();
    expect(screen.getByText("Payment settings are for this community's managers.")).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Upgrade now' })).toBeNull();
  });

  it('tells a property manager the root manager can change the plan', async () => {
    h.membership.mockResolvedValue(
      manager({ role: 'property_manager', communityType: 'hoa_720', subscriptionPlan: 'essentials' }),
    );
    await renderRoute();
    expect(screen.queryByRole('link', { name: 'Upgrade now' })).toBeNull();
    expect(screen.getByText(/root manager can change the plan/).closest('div[class*="border-t"]')).not.toBeNull();
  });

  it('draws both sections for a manager on a plan with finance', async () => {
    h.membership.mockResolvedValue(manager());
    await renderRoute();
    expect(screen.getByText('connect-body')).toBeDefined();
    expect(screen.getByText('fee-body')).toBeDefined();
    // Control: for a manager the same menu does mark Payments current.
    expect(
      document.querySelector('nav[aria-label="Settings"] [aria-current="page"]')?.textContent,
    ).toBe('Payments');
    expect(screen.getByText(/§718\.111\(14\)/)).toBeDefined();
  });
});
