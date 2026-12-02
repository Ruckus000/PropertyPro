/**
 * Make Payment as a dialog: its name, keyboard behaviour and focus, and the two
 * things Radix's modal does that would break Stripe's own window (3D Secure, bank
 * login), which Stripe adds to <body>, outside the dialog. The portal renders the
 * real form; Stripe's packages are stubbed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type ConfirmResult = { error?: { message?: string } };

const h = vi.hoisted(() => ({
  confirmPayment: vi.fn(),
  refetch: vi.fn(),
  elements: { kind: 'elements' },
  intent: {
    isError: false,
    error: null as Error | null,
    mutate: vi.fn(),
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/communities/1/payments',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-payment-portal', () => ({
  usePaymentStatement: () => ({
    data: {
      unitId: 301, balanceCents: 70000, ledgerEntries: [],
      lineItems: [1, 2].map((id) => ({
        id, assessmentId: id, unitId: 301, amountCents: 35000, lateFeeCents: 0, status: 'pending',
        dueDate: '2026-04-01', paidAt: null, paymentIntentId: null,
      })),
    },
    isLoading: false, isPending: false, error: null, refetch: h.refetch,
  }),
  usePaymentFeePolicy: () => ({ data: 'association_absorbs' }),
}));
vi.mock('@/hooks/use-payment-intent', () => ({
  useCreatePaymentIntent: () => ({ mutateAsync: h.intent.mutate }),
  useUpdatePaymentIntentMethod: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
}));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn(() => Promise.resolve(null)) }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: ReactNode }) => <>{children}</>,
  PaymentElement: () => <input aria-label="Card number" />,
  useStripe: () => ({ confirmPayment: h.confirmPayment }),
  useElements: () => h.elements,
}));

async function openDialog(row = 1) {
  const { PaymentPortal } = await import('@/components/finance/payment-portal');
  render(
    <>
      <button>Behind</button>
      <PaymentPortal communityId={1} userRole="owner" paymentsEnabled />
    </>,
  );
  const payNow = screen.getAllByRole('button', { name: 'Pay Now' })[row]!;
  await userEvent.click(payNow);
  const dialog = await screen.findByRole('dialog', { name: 'Make Payment' }, { timeout: 10000 });
  await within(dialog).findByText('Subtotal', {}, { timeout: 10000 });
  // The payment is prepared after the dialog opens: wait for the form or its error.
  await waitFor(() =>
    expect(
      within(dialog).queryByRole('button', { name: /^Pay \$/ }) ?? within(dialog).queryByRole('alert'),
    ).not.toBeNull(),
  );
  return { dialog, payNow };
}

const payButton = () => screen.getByRole('button', { name: /^Pay \$/ });

/** Press Pay with a confirmation that stays open until the test settles it. */
async function submitAndHold() {
  let settle!: (result: ConfirmResult) => void;
  let fail!: (error: Error) => void;
  h.confirmPayment.mockReturnValue(new Promise<ConfirmResult>((res, rej) => { settle = res; fail = rej; }));
  await userEvent.click(payButton());
  await screen.findByRole('button', { name: 'Processing...' });
  return { settle: (r: ConfirmResult) => act(async () => settle(r)), fail: (e: Error) => act(async () => fail(e)) };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.intent.isError = false;
  h.intent.error = null;
  h.intent.mutate.mockImplementation(async () => {
    if (h.intent.isError) throw h.intent.error;
    return { paymentIntentId: 'pi_1', clientSecret: 'cs_1', feePolicy: 'association_absorbs', stripeAccountId: 'acct_1' };
  });
});
afterEach(() => {
  document.querySelectorAll('[data-outside]').forEach((el) => el.remove());
});

describe('Make Payment dialog', () => {
  it('is a dialog named Make Payment, with a named close button', async () => {
    const { dialog } = await openDialog();
    expect(screen.getAllByRole('dialog')).toEqual([dialog]);
    expect(within(dialog).getByRole('heading', { name: 'Make Payment' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('moves focus into itself and keeps Tab there', async () => {
    const { dialog } = await openDialog();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    for (let i = 0; i < 8; i += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    for (let i = 0; i < 8; i += 1) {
      await userEvent.tab({ shift: true });
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['Close', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
  ])('closes on %s and gives focus back to the Pay Now that opened it', async (_how, close) => {
    const { payNow } = await openDialog();
    // Safari does not focus a button on click, so the opener must not be read from focus.
    act(() => (document.activeElement as HTMLElement).blur());
    await close();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(payNow).toHaveFocus());
  });

  it('stays open on a click outside it', async () => {
    const { dialog } = await openDialog();
    const overlay = dialog.previousElementSibling as HTMLElement;
    expect(overlay).toHaveClass('fixed', 'inset-0');
    await userEvent.click(overlay);
    expect(dialog).toBeInTheDocument();
  });

  it('cannot be closed while a payment is submitting, and can once it fails', async () => {
    const { dialog } = await openDialog();
    const held = await submitAndHold();

    await userEvent.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(within(dialog).getByRole('status')).toHaveTextContent(/processing your payment/i);

    await held.settle({ error: { message: 'Your card was declined.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Your card was declined.');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('can be closed again when confirming throws at once', async () => {
    await openDialog();
    h.confirmPayment.mockImplementation(() => { throw new Error('IntegrationError'); });
    await userEvent.click(payButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t confirm this payment/i);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('can be closed again when confirming rejects instead of returning an error', async () => {
    await openDialog();
    const held = await submitAndHold();
    await held.fail(new Error('network'));
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t confirm this payment/i);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends focus to the Upcoming tab after a payment, because the paid row goes away', async () => {
    await openDialog();
    const held = await submitAndHold();
    await held.settle({});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(h.refetch).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Upcoming/ })).toHaveFocus());
  });

  it('confirms with the same return_url and redirect as before', async () => {
    await openDialog();
    await submitAndHold();
    expect(h.confirmPayment).toHaveBeenCalledWith({
      elements: h.elements,
      confirmParams: { return_url: `${window.location.origin}/payments/success?communityId=1` },
      redirect: 'if_required',
    });
  });

  it("shows the server's reason in the form when no payment could be prepared", async () => {
    h.intent.isError = true;
    h.intent.error = new Error('A payment for this charge is already processing.');
    const { dialog } = await openDialog();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A payment for this charge is already processing.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try Again' }));
    expect(h.intent.mutate).toHaveBeenCalledTimes(2);
  });
});

describe("Stripe's own window, which opens outside the dialog", () => {
  function addOutside<T extends keyof HTMLElementTagNameMap>(tag: T) {
    const el = document.createElement(tag);
    el.setAttribute('data-outside', '');
    el.tabIndex = 0;
    document.body.prepend(el);
    return el;
  }

  it('keeps focus that lands in a frame outside the dialog', async () => {
    await openDialog();
    const frame = addOutside('iframe');
    act(() => frame.focus());
    expect(frame).toHaveFocus();
  });

  // WebKit reports the frame as the focusout's relatedTarget.
  it('is not pulled back by the focusout that moves focus into that frame', async () => {
    const { dialog } = await openDialog();
    const frame = addOutside('iframe');
    act(() => frame.focus());
    act(() => {
      within(dialog).getByRole('button', { name: 'Close' })
        .dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: frame }));
    });
    expect(frame).toHaveFocus();
  });

  it('still pulls focus back from anything else outside the dialog', async () => {
    const { dialog } = await openDialog();
    const other = addOutside('button');
    act(() => other.focus());
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('stops exempting frames once the dialog has closed', async () => {
    await openDialog();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const seen = vi.fn();
    document.addEventListener('focusin', seen);
    const frame = addOutside('iframe');
    act(() => frame.focus());
    document.removeEventListener('focusin', seen);
    expect(seen).toHaveBeenCalled();
  });

  it('can be clicked: the page rule undoes the pointer-events the dialog puts on <body>', async () => {
    const css = readFileSync(resolve(__dirname, '../../src/app/globals.css'), 'utf8');
    const rule = css.match(/body:has\(([^)]+)\)\s*\{\s*pointer-events:\s*auto\s*!important;\s*\}/);
    expect(rule).not.toBeNull();
    const { dialog } = await openDialog();
    expect(document.body.style.pointerEvents).toBe('none');
    expect(dialog.querySelector(rule![1]!)).not.toBeNull();
  });

  // Firefox ignores iframe.focus() inside a keydown handler, so Radix's wrap from
  // the last control to the card frame leaves focus where it was.
  it('wraps from the last control to the card frame when the first try is ignored', async () => {
    const { dialog } = await openDialog();
    const frame = document.createElement('iframe');
    frame.tabIndex = 0;
    let inKeydown = false;
    const start = () => { inKeydown = true; };
    const end = () => { inKeydown = false; };
    window.addEventListener('keydown', start, true);
    window.addEventListener('keydown', end);
    const realFocus = frame.focus.bind(frame);
    Object.defineProperty(frame, 'focus', { value: () => { if (!inKeydown) realFocus(); } });
    dialog.prepend(frame);

    const close = screen.getByRole('button', { name: 'Close' });
    act(() => close.focus());
    await userEvent.tab();
    await waitFor(() => expect(frame).toHaveFocus());
    window.removeEventListener('keydown', start, true);
    window.removeEventListener('keydown', end);
  });
});
