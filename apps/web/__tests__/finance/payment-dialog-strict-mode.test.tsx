/**
 * The payment form reports what the server said, under React's strict mode.
 *
 * Strict mode (every `next dev`) mounts, unmounts and remounts each component
 * once. The form starts its request on mount, so the request belongs to the
 * first mount; its answer must still reach what the resident sees.
 */
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const paymentElementOptions = vi.hoisted(() => ({ last: null as unknown }));

vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn(() => Promise.resolve(null)) }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div data-testid="elements">{children}</div>,
  PaymentElement: ({ options }: { options?: unknown }) => {
    paymentElementOptions.last = options;
    return <div>Payment element</div>;
  },
  useStripe: () => null,
  useElements: () => null,
}));

const lineItem = { id: 1, amountCents: 35_000, dueDate: '2026-11-01', status: 'overdue', lateFeeCents: 2_500 };

async function renderDialog() {
  const { PaymentDialog } = await import('@/components/finance/payment-dialog');
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <PaymentDialog
          communityId={1}
          lineItem={lineItem}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onSubmittingChange={vi.fn()}
        />
      </QueryClientProvider>
    </StrictMode>,
  );
}

const createCalls = (mock: { mock: { calls: unknown[][] } }) =>
  mock.mock.calls.filter(([url]) => String(url).endsWith('/api/v1/payments/create-intent')).length;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('payment form under strict mode', () => {
  it('shows the reason the server refused, not a loading placeholder', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ error: { message: 'Stripe Connect onboarding is incomplete for this community' } }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await renderDialog();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Stripe Connect onboarding is incomplete for this community',
    );
    expect(createCalls(fetchMock)).toBe(1);
  });

  it('shows the payment form once the payment is ready', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            paymentIntentId: 'pi_1',
            clientSecret: 'pi_1_secret',
            amountCents: 37_500,
            convenienceFeeCents: 0,
            totalChargeCents: 37_500,
            currency: 'usd',
            feePolicy: 'association_absorbs',
            stripeAccountId: 'acct_1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await renderDialog();

    expect(await screen.findByTestId('elements')).toBeInTheDocument();
    expect(createCalls(fetchMock)).toBe(1);
    // Card and bank only: Link would offer Klarna instalments (owner decision, 2026-12-02).
    expect(paymentElementOptions.last).toMatchObject({ wallets: { link: 'never' } });
  });
});
