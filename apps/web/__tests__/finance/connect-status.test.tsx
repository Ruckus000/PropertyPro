/**
 * Unit tests for ConnectStatus (B5 batch #1, drain #22).
 *
 * Post-drain: status query + onboarding mutation live in `use-stripe-connect`.
 * Tests mock that hook; the component is rendered inside a QueryClientProvider
 * because it still calls `useQueryClient()` for cache invalidation.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiRequestError } from '../../src/lib/api/request-json';
import type { ConnectStatusData } from '../../src/hooks/use-stripe-connect';

const useStatusMock = vi.fn();
const onboardMutateMock = vi.fn();
const useOnboardMock = vi.fn();
const refetchMock = vi.fn();

vi.mock('@/hooks/use-stripe-connect', () => ({
  useStripeConnectStatus: () => useStatusMock(),
  useStartStripeOnboarding: () => useOnboardMock(),
  stripeConnectStatusKey: (id: number) => ['stripe-connect-status', id],
}));

import { ConnectStatus } from '../../src/components/finance/connect-status';

function setStatus(state: {
  data?: ConnectStatusData;
  isPending?: boolean;
  isError?: boolean;
}) {
  useStatusMock.mockReturnValue({
    data: state.data,
    isPending: state.isPending ?? false,
    isError: state.isError ?? false,
    refetch: refetchMock,
  });
}

function renderConnect() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConnectStatus communityId={42} />
    </QueryClientProvider>,
  );
}

const fullyConnected: ConnectStatusData = {
  connected: true,
  stripeAccountId: 'acct_9',
  onboardingComplete: true,
  chargesEnabled: true,
  payoutsEnabled: true,
};

describe('ConnectStatus', () => {
  beforeEach(() => {
    useStatusMock.mockReset();
    refetchMock.mockReset();
    useOnboardMock.mockReset();
    onboardMutateMock.mockReset();
    useOnboardMock.mockReturnValue({ mutate: onboardMutateMock, isPending: false });
  });

  it('says the status could not be loaded on status error', () => {
    setStatus({ isError: true });
    renderConnect();
    expect(
      screen.getByText(/couldn’t load the payment connection status/),
    ).toBeDefined();
  });

  it('renders the fully-connected state', () => {
    setStatus({ data: fullyConnected });
    renderConnect();
    expect(screen.getByText('Connected')).toBeDefined();
    expect(
      screen.getByText('Account acct_9 is active. Payments and payouts are enabled.'),
    ).toBeDefined();
  });

  it('renders the not-connected state and starts onboarding on click', () => {
    setStatus({
      data: {
        connected: false,
        stripeAccountId: null,
        onboardingComplete: false,
        chargesEnabled: false,
        payoutsEnabled: false,
      },
    });
    renderConnect();
    expect(screen.getByText('Not connected')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Connect with Stripe' }));
    expect(onboardMutateMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it('renders the setup-incomplete state', () => {
    setStatus({
      data: {
        connected: true,
        stripeAccountId: 'acct_1',
        onboardingComplete: false,
        chargesEnabled: false,
        payoutsEnabled: false,
      },
    });
    renderConnect();
    expect(screen.getByText('Setup incomplete')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Resume Setup' })).toBeDefined();
  });

  it('renders the under-review state when details are submitted but charges are off', () => {
    setStatus({
      data: {
        connected: true,
        stripeAccountId: 'acct_1',
        onboardingComplete: true,
        chargesEnabled: false,
        payoutsEnabled: false,
      },
    });
    renderConnect();
    expect(screen.getByText('In review')).toBeDefined();
    expect(screen.queryByText('Not connected')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect with Stripe' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open Stripe Setup' }));
    expect(onboardMutateMock).toHaveBeenCalledTimes(1);
  });

  it('refetches when Try again is chosen on the failed-read error', () => {
    setStatus({ isError: true });
    renderConnect();
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t load the payment connection status/);
    expect(screen.queryByText('Not connected')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the status and warns when a refresh fails with data held', () => {
    setStatus({ data: fullyConnected, isError: true });
    renderConnect();
    expect(screen.getByText('Connected')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows the server words when starting onboarding fails', () => {
    setStatus({ data: { ...fullyConnected, connected: false } });
    renderConnect();
    fireEvent.click(screen.getByRole('button', { name: 'Connect with Stripe' }));
    const { onError } = onboardMutateMock.mock.calls[0]![1] as { onError: (e: Error) => void };
    act(() => onError(new ApiRequestError('Stripe is not enabled for this community.', { status: 403 })));
    expect(screen.getByText('Stripe is not enabled for this community.')).toBeDefined();
  });

  it.each([
    ['connected', fullyConnected, 'Connected'],
    ['not connected', { ...fullyConnected, connected: false }, 'Not connected'],
    ['incomplete', { ...fullyConnected, onboardingComplete: false, chargesEnabled: false }, 'Setup incomplete'],
    ['in review', { ...fullyConnected, chargesEnabled: false }, 'In review'],
  ] as const)('shows the %s word', (_n, data, word) => {
    setStatus({ data });
    renderConnect();
    expect(screen.getByText(word)).toBeDefined();
  });
});
