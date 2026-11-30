/**
 * Pay Now while the payment form's chunk is slow, and when it never arrives.
 * Its own file because payment-portal.test.tsx stubs the dialog as always present,
 * and React.lazy keeps the first result: every case needs a fresh module.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ load: vi.fn<() => Promise<Record<string, unknown>>>() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/communities/1/payments',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-payment-portal', () => ({
  usePaymentStatement: () => ({
    data: {
      unitId: 301, balanceCents: 35000, ledgerEntries: [],
      lineItems: [{ id: 1, assessmentId: 1, unitId: 301, amountCents: 35000, lateFeeCents: 0, status: 'pending', dueDate: '2026-04-01', paidAt: null, paymentIntentId: null }],
    },
    isLoading: false, isPending: false, error: null, refetch: vi.fn(),
  }),
  usePaymentFeePolicy: () => ({ data: 'association_absorbs' }),
}));
const Stub = ({ onClose }: { onClose: () => void }) => (
  <div role="dialog" aria-label="Make Payment">
    <button onClick={onClose}>Cancel payment</button>
  </div>
);

async function openPortal() {
  const { PaymentPortal } = await import('@/components/finance/payment-portal');
  render(<PaymentPortal communityId={1} userRole="owner" paymentsEnabled />);
  return screen.getByRole('button', { name: 'Pay Now' });
}

beforeEach(() => {
  vi.resetModules();
  h.load.mockReset();
  // Per case: vitest keeps a vi.mock factory's first result across resetModules.
  vi.doMock('@/components/finance/payment-dialog', () => h.load());
});

describe('payment form loading', () => {
  it('can be cancelled while the form is still loading, and does not open later', async () => {
    let arrive!: (m: Record<string, unknown>) => void;
    h.load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    await userEvent.click(await openPortal());

    const loading = await screen.findByRole('status');
    expect(loading).toHaveTextContent('Loading payment form…');
    // At the document root, not inside the page's spacing and container boxes.
    expect(loading.closest('.fixed')?.parentElement).toBe(document.body);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Loading payment form…')).not.toBeInTheDocument();

    arrive({ PaymentDialog: Stub });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says so and keeps the page when the form cannot be downloaded', async () => {
    h.load.mockRejectedValue(new Error('ChunkLoadError'));
    // A bare click: userEvent hovers first, and vitest hands the second of two
    // concurrent imports of a rejecting mock the REAL module.
    fireEvent.click(await openPortal());

    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't load the payment form, so no payment was started");
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Pay Now' })).toBeInTheDocument();
  });

  it('a failed preload is not an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      h.load.mockRejectedValue(new Error('ChunkLoadError'));
      await userEvent.hover(await openPortal());
      await waitFor(() => expect(h.load).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 50));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
