/**
 * Connect status on the settings template: a failed read is a SectionError with
 * Try again, and each of the four states shows its glyph word and its one action.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConnectStatusData } from '../../src/hooks/use-stripe-connect';

const h = vi.hoisted(() => ({ status: vi.fn(), onboard: vi.fn(), mutate: vi.fn() }));

vi.mock('@/hooks/use-stripe-connect', () => ({
  useStripeConnectStatus: () => h.status(),
  useStartStripeOnboarding: () => h.onboard(),
  stripeConnectStatusKey: (id: number) => ['stripe-connect-status', id],
}));

import { ConnectStatus } from '../../src/components/finance/connect-status';

const base: ConnectStatusData = {
  connected: false,
  stripeAccountId: null,
  onboardingComplete: false,
  chargesEnabled: false,
  payoutsEnabled: false,
};

function renderConnect() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <ConnectStatus communityId={42} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.onboard.mockReturnValue({ mutate: h.mutate, isPending: false });
});

describe('ConnectStatus', () => {
  it('shows a SectionError and refetches on Try again when the read fails', () => {
    const refetch = vi.fn();
    h.status.mockReturnValue({ data: undefined, isPending: false, isError: true, refetch });
    renderConnect();
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t load the payment connection status/);
    expect(screen.queryByText('Not connected')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the status and warns when a refresh fails with data held', () => {
    h.status.mockReturnValue({
      data: { ...base, connected: true, onboardingComplete: true, chargesEnabled: true, payoutsEnabled: true, stripeAccountId: 'acct_1' },
      isPending: false,
      isError: true,
      refetch: vi.fn(),
    });
    renderConnect();
    expect(screen.getByText('Connected')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  });

  const cases: Array<[string, ConnectStatusData, string, string | null]> = [
    ['not connected', base, 'Not connected', 'Connect with Stripe'],
    ['setup incomplete', { ...base, connected: true, stripeAccountId: 'a' }, 'Setup incomplete', 'Resume Setup'],
    [
      'under review',
      { ...base, connected: true, stripeAccountId: 'a', onboardingComplete: true },
      'Stripe is reviewing your account',
      'Open Stripe Setup',
    ],
    [
      'connected',
      { connected: true, stripeAccountId: 'a', onboardingComplete: true, chargesEnabled: true, payoutsEnabled: true },
      'Connected',
      null,
    ],
  ];

  it.each(cases)('%s: shows its word and action', (_name, data, word, action) => {
    h.status.mockReturnValue({ data, isPending: false, isError: false, refetch: vi.fn() });
    renderConnect();
    expect(screen.getByText(word)).toBeDefined();
    if (action) {
      fireEvent.click(screen.getByRole('button', { name: action }));
      expect(h.mutate).toHaveBeenCalledTimes(1);
    } else {
      expect(screen.queryByRole('button')).toBeNull();
    }
  });
});
