import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * Billing on the settings template: what each viewer sees. Everything is mocked;
 * nothing here reaches Stripe.
 */

const { useMyRootlessMock } = vi.hoisted(() => ({ useMyRootlessMock: vi.fn() }));

vi.mock('@/hooks/use-claim-root', () => ({ useMyRootless: useMyRootlessMock }));
vi.mock('@/hooks/use-reauth', () => ({
  useReauth: () => ({
    triggerReauth: vi.fn(),
    isOpen: false,
    onCancel: vi.fn(),
    verify: vi.fn(),
  }),
}));
vi.mock('@/components/auth/reauth-modal', () => ({ ReauthModal: () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { BillingPageClient } from '@/components/settings/billing-page-client';

const base = {
  communityId: 42,
  communityName: 'Sunset Condos',
  subscriptionPlan: 'essentials',
  subscriptionStatus: 'active',
  subscriptionInterval: 'month' as const,
  stripeCustomerId: 'cus_abc',
  paymentFailedAt: null,
};

describe('BillingPageClient on the settings template', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useMyRootlessMock.mockReturnValue({ data: [] });
  });

  it('shows a property manager the plan, status and interval, and no actions', () => {
    render(<BillingPageClient {...base} canView canManage={false} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Current plan' })).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText(/billed monthly/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /billing actions/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invoices|manage subscription|payment method/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /change plan/i })).not.toBeInTheDocument();
  });

  it('gives the root manager the actions', () => {
    render(<BillingPageClient {...base} canView canManage />);

    expect(screen.getByRole('heading', { name: /billing actions/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /change plan/i })).toHaveAttribute(
      'href',
      '/settings/billing/change-plan?communityId=42',
    );
    expect(screen.getByRole('button', { name: /open: view invoices/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open: cancel subscription/i })).toBeInTheDocument();
  });

  it('offers a resident, given a payload with no Stripe ids, no billing actions', () => {
    render(
      <BillingPageClient
        {...base}
        stripeCustomerId={null}
        paymentFailedAt={null}
        canView={false}
        canManage={false}
      />,
    );

    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /billing actions/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/contact your community's root manager/i)).toBeInTheDocument();
  });

  it('explains the bounce from the root gate in a banner', () => {
    render(<BillingPageClient {...base} canView canManage={false} bouncedFromRootGate />);

    expect(screen.getByRole('status')).toHaveTextContent(/only the root manager can change billing/i);
  });

  it('shows the payment-failed banner with its action only to the root manager', () => {
    const { rerender } = render(
      <BillingPageClient {...base} paymentFailedAt="2026-09-20T12:00:00.000Z" canView canManage />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/payment failed on/i);
    // Banner action plus the Billing actions row.
    expect(screen.getAllByRole('button', { name: /update payment method/i }).length).toBeGreaterThan(1);

    rerender(
      <BillingPageClient {...base} paymentFailedAt="2026-09-20T12:00:00.000Z" canView canManage={false} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/payment failed on/i);
    expect(screen.queryByRole('button', { name: /update payment method/i })).not.toBeInTheDocument();
  });

  it('omits the interval when the Stripe read failed', () => {
    render(<BillingPageClient {...base} subscriptionInterval={null} canView canManage={false} />);
    expect(screen.queryByText(/billed (monthly|annually)/i)).not.toBeInTheDocument();
  });

  it('puts "Choose a plan" in the section footer when there is no plan', () => {
    render(<BillingPageClient {...base} subscriptionPlan={null} canView canManage />);
    const link = screen.getByRole('link', { name: /choose a plan/i });
    // In the section's footer, as the filled (default) primary, small on desktop.
    expect(link.closest('section')).not.toBeNull();
    expect(link.closest('div[class*="border-t"]')).not.toBeNull();
    expect(link.className).toMatch(/bg-interactive/);
    expect(link.className).toMatch(/md:h-7/);
  });

  it('puts the claim action in a section footer for a PM in a rootless community', () => {
    useMyRootlessMock.mockReturnValue({
      data: [{ id: 42, name: 'Sunset Condos', slug: 'sunset-condos' }],
    });
    render(<BillingPageClient {...base} canView canManage={false} />);
    const link = screen.getByRole('link', { name: /claim root manager/i });
    expect(link.closest('section')).not.toBeNull();
    expect(link.closest('div[class*="border-t"]')).not.toBeNull();
    expect(link.className).toMatch(/bg-interactive/);
    expect(link.className).toMatch(/md:h-7/);
  });

  it('shows a canceled root manager with Stripe the old portal rows only', () => {
    render(<BillingPageClient {...base} subscriptionPlan={null} canView canManage />);
    expect(screen.getByRole('button', { name: /open: view invoices/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open: update payment method/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open: cancel subscription/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /manage subscription/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^change plan/i })).not.toBeInTheDocument();
  });
});
