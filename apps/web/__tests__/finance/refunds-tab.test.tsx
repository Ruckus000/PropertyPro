/**
 * The Payments page's Refunds view: what each payment says, what a click sends,
 * and that nothing is ever shown as done before it is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { axe } from 'vitest-axe';
import { RefundsTab } from '@/components/finance/refunds-tab';
import type { SurplusPaymentItem } from '@/hooks/use-surplus-payments';

const base: SurplusPaymentItem = {
  id: 7,
  unitId: 3,
  unitLabel: 'A • Unit 301',
  payerName: 'Rosa Diaz',
  dueDate: '2026-01-15',
  amountCents: 25_000,
  refundedCents: 0,
  stripeFeeCents: 755,
  reason: 'duplicate',
  status: 'open',
  unconfirmed: false,
  failureReason: null,
  automatic: false,
  takenBack: false,
  paysForCharge: false,
  createdAt: '2026-01-16T15:00:00.000Z',
  requestedAt: null,
};

let payments: SurplusPaymentItem[] | 'error';
let rule: { autoRefundDuplicates: boolean } | 'error';
/** What the server says to a refund POST. */
let onRefund: () => { status: number; body: unknown };
let onRule: () => { status: number; body: unknown };
const sent: Array<{ method: string; url: string; body: unknown }> = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refusal = (status: number, message: string) => ({ status, body: { error: { code: 'X', message } } });

beforeEach(() => {
  payments = [base];
  rule = { autoRefundDuplicates: false };
  sent.length = 0;
  onRefund = () => {
    payments = [{ ...base, status: 'refunded', refundedCents: 25_000 }];
    return { status: 200, body: { data: payments[0] } };
  };
  onRule = () => {
    rule = { autoRefundDuplicates: true };
    return { status: 200, body: { data: rule } };
  };
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ method, url, body: JSON.parse(String(init?.body)) });
    if (url.includes('/refund-rule')) {
      if (method === 'PATCH') {
        const r = onRule();
        return json(r.status, r.body);
      }
      return rule === 'error' ? json(500, { error: {} }) : json(200, { data: rule });
    }
    if (url.includes('/surplus/')) {
      const r = onRefund();
      return json(r.status, r.body);
    }
    return payments === 'error'
      ? json(500, { error: {} })
      : json(200, {
          data: { data: payments, pagination: { nextCursor: null, hasMore: false, pageSize: 100 } },
        });
  });
});

function show(userRole = 'property_manager') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <RefundsTab communityId={3} userRole={userRole} timeZone="America/New_York" />
      </QueryClientProvider>,
    ),
  };
}

const row = async () => (await screen.findByText(/from A • Unit 301/)).closest('li')!;

describe('what a payment says', () => {
  it('names the money, the unit, the payer and why it is here', async () => {
    show();
    const item = within(await row());
    expect(item.getByText('$250.00')).toBeInTheDocument();
    expect(item.getByText(/A • Unit 301, Rosa Diaz/)).toBeInTheDocument();
    expect(item.getByText(/due Jan 15, 2026 that was already paid/)).toBeInTheDocument();
    expect(item.getByText('Refund due')).toBeInTheDocument();
  });

  it.each<[string, Partial<SurplusPaymentItem>, RegExp, RegExp | null]>([
    ['cancelled charge', { reason: 'charge_cancelled' }, /^Refund due$/, /had been cancelled/],
    ['bank refund', { status: 'pending' }, /^Refund under way$/, /resident's bank/],
    ['unconfirmed', { status: 'pending', unconfirmed: true }, /^Not confirmed by Stripe$/, /not be sent twice/],
    ['done', { status: 'refunded' }, /^Refunded$/, null],
    ['done by the rule', { status: 'refunded', automatic: true }, /^Refunded$/, /automatic refund rule/],
    ['failed', { status: 'failed', failureReason: 'insufficient_funds' }, /^Refund failed$/, /balance was too low/],
    ['failed, unknown reason', { status: 'failed', failureReason: 'zzz' }, /^Refund failed$/, /refused it/],
    ['now the only payment', { paysForCharge: true }, /^Pays for the charge$/, /Nothing to refund/],
    ['failed, and now the only payment', { status: 'failed', paysForCharge: true }, /^Pays for the charge$/, /did not go through/],
    ['lost to a dispute', { takenBack: true }, /^Disputed with the bank$/, /Do not refund it/],
    ['part returned', { refundedCents: 10_000 }, /^Refund due$/, /\$100.00 already returned, \$150.00 to go/],
  ])('%s', async (_name, over, word, detail) => {
    payments = [{ ...base, ...over }];
    show();
    const item = within(await row());
    expect(item.getByText(word)).toBeInTheDocument();
    if (detail) expect(item.getByText(detail)).toBeInTheDocument();
  });

  it.each<[string, Partial<SurplusPaymentItem>, string | null]>([
    ['open', {}, 'Refund $250.00 to A • Unit 301, Rosa Diaz'],
    ['part returned', { refundedCents: 10_000 }, 'Refund $150.00 to A • Unit 301, Rosa Diaz'],
    ['failed', { status: 'failed' }, 'Try again: refund $250.00 to A • Unit 301, Rosa Diaz'],
    ['pending', { status: 'pending' }, 'Check with Stripe: refund to A • Unit 301, Rosa Diaz'],
    ['refunded', { status: 'refunded' }, null],
    ['the only payment left', { paysForCharge: true }, null],
    ['lost to a dispute', { takenBack: true }, null],
  ])('offers the right action: %s', async (_name, over, name) => {
    payments = [{ ...base, ...over }];
    show();
    const buttons = within(await row()).queryAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(name ? [name] : []);
  });

  it('puts what needs a person first, then what is waiting, then what is finished', async () => {
    payments = [
      { ...base, id: 3, status: 'refunded', unitLabel: 'Unit 1' },
      { ...base, id: 2, status: 'pending', unitLabel: 'Unit 2' },
      { ...base, id: 1, status: 'failed', unitLabel: 'Unit 3' },
    ];
    show();
    await screen.findByText(/from Unit 3/);
    expect(screen.getAllByText(/from Unit/).map((el) => el.textContent)).toEqual([
      ' from Unit 3, Rosa Diaz',
      ' from Unit 2, Rosa Diaz',
      ' from Unit 1, Rosa Diaz',
    ]);
  });

  it('an empty list that could not be read again is not called empty', async () => {
    payments = [];
    const { client } = show();
    await screen.findByText('No payments to refund');
    payments = 'error';
    await client.refetchQueries();
    expect(await screen.findByText(/couldn't load the payments/)).toBeInTheDocument();
    expect(screen.queryByText('No payments to refund')).not.toBeInTheDocument();
  });

  it('empty, loading and failed are three different things', async () => {
    payments = [];
    const { unmount } = show();
    expect(screen.getByText('Loading payments to refund')).toBeInTheDocument();
    expect(await screen.findByText('No payments to refund')).toBeInTheDocument();
    unmount();
    payments = 'error';
    show();
    expect(await screen.findByText(/couldn't load the payments/)).toBeInTheDocument();
    expect(screen.queryByText('No payments to refund')).not.toBeInTheDocument();
  });
});

describe('refunding', () => {
  const ask = async () => {
    const user = userEvent.setup();
    show();
    await user.click(within(await row()).getByRole('button'));
    return { user, dialog: await screen.findByRole('alertdialog') };
  };

  it('asks first, saying how much, to whom and what it costs', async () => {
    const { dialog } = await ask();
    expect(sent).toEqual([]);
    expect(within(dialog).getByText('Refund $250.00 to Rosa Diaz?')).toBeInTheDocument();
    expect(within(dialog).getByText(/processing fee of \$7\.55.*association pays/)).toBeInTheDocument();
    expect(within(dialog).getByText(/PropertyPro fee is returned to the association/)).toBeInTheDocument();
  });

  it('"Not now" sends nothing and gives the focus back', async () => {
    const { user } = await ask();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(sent).toEqual([]);
    await waitFor(() => expect(within(screen.getByText(/from A/).closest('li')!).getByRole('button')).toHaveFocus());
  });

  it('sends one request and then shows what the server says', async () => {
    const { user } = await ask();
    await user.click(screen.getByRole('button', { name: 'Refund $250.00' }));
    expect(await screen.findByText('Refunded')).toBeInTheDocument();
    expect(sent).toEqual([
      { method: 'POST', url: '/api/v1/payments/surplus/7/refund', body: { communityId: 3, action: 'refund' } },
    ]);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(document.body).not.toHaveFocus());
  });

  it('a pending answer closes the question and says "under way", not "refunded"', async () => {
    onRefund = () => {
      payments = [{ ...base, status: 'pending' }];
      return { status: 200, body: { data: payments[0] } };
    };
    const { user } = await ask();
    await user.click(screen.getByRole('button', { name: 'Refund $250.00' }));
    expect(await screen.findByText('Refund under way')).toBeInTheDocument();
    expect(screen.queryByText('Refunded')).not.toBeInTheDocument();
  });

  it.each<[string, Partial<SurplusPaymentItem>, RegExp]>([
    ['it worked', { status: 'refunded', refundedCents: 25_000 }, /Refunded.*\$250\.00.*Rosa Diaz/],
    ['Stripe refused', { status: 'failed', failureReason: 'insufficient_funds' }, /Refund failed.*Rosa Diaz.*balance was too low/],
  ])('says out loud how it ended: %s', async (_name, over, words) => {
    onRefund = () => {
      payments = [{ ...base, ...over }];
      return { status: 200, body: { data: payments[0] } };
    };
    const { user } = await ask();
    await user.click(screen.getByRole('button', { name: 'Refund $250.00' }));
    await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(words));
    expect(screen.getByTestId('refund-announcement')).toHaveAttribute('role', 'status');
  });

  it('says out loud what a check found', async () => {
    payments = [{ ...base, status: 'pending' }];
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: /^Check with Stripe/ }));
    await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Refunded/));
  });

  it('a refusal keeps the question open and says why, with no second button to press', async () => {
    onRefund = () => refusal(409, 'Another payment may not cover this charge.');
    const { user, dialog } = await ask();
    await user.click(screen.getByRole('button', { name: 'Refund $250.00' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('may not cover this charge');
    expect(within(dialog).queryByRole('button', { name: 'Refund $250.00' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('an answer that never came: the list is read again and says so', async () => {
    onRefund = () => {
      payments = [{ ...base, status: 'pending', unconfirmed: true }];
      return refusal(503, "Stripe didn't confirm this refund.");
    };
    const { user } = await ask();
    await user.click(screen.getByRole('button', { name: 'Refund $250.00' }));
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Not confirmed by Stripe')).toBeInTheDocument();
  });

  it('checking a pending refund asks nothing and shows the answer', async () => {
    payments = [{ ...base, status: 'pending' }];
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: /^Check with Stripe/ }));
    expect(await screen.findByText('Refunded')).toBeInTheDocument();
    expect(sent.map((s) => s.body)).toEqual([{ communityId: 3, action: 'check' }]);
  });

  describe('checks that overlap', () => {
    const A: SurplusPaymentItem = { ...base, id: 1, unitLabel: 'Unit A', payerName: 'Ann', status: 'pending' };
    const B: SurplusPaymentItem = { ...base, id: 2, unitLabel: 'Unit B', payerName: 'Ben', status: 'pending' };
    const answers = new Map<string, (r: Response) => void>();

    beforeEach(() => {
      answers.clear();
      payments = [A, B];
      const serve = globalThis.fetch;
      vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
        const id = /surplus\/(\d)\/refund/.exec(String(input))?.[1];
        return id ? new Promise<Response>((resolve) => answers.set(id, resolve)) : serve(input, init);
      });
    });
    const check = (name: string) => screen.findByRole('button', { name: new RegExp(`^Check with Stripe: refund to ${name}`) });
    const answer = (id: string, item: SurplusPaymentItem) => {
      payments = (payments as SurplusPaymentItem[]).map((p) => (p.id === item.id ? item : p));
      answers.get(id)!(json(200, { data: item }));
    };

    it('each row keeps its own progress, answer and error', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      await user.click(await check('Unit B'));
      expect(await check('Unit A')).toHaveTextContent('Checking');
      expect(await check('Unit B')).toHaveTextContent('Checking');
      answers.get('1')!(json(503, { error: { code: 'X', message: "We couldn't reach Stripe." } }));
      const rowA = (await screen.findByText(/from Unit A/)).closest('li')!;
      expect(await within(rowA).findByRole('alert')).toHaveTextContent("couldn't reach Stripe");
      expect(await check('Unit B')).toHaveTextContent('Checking');
      answer('2', { ...B, status: 'refunded' });
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Refunded.*Ben/));
    });

    it('a second click while checking sends nothing', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      const sending = answers.get('1');
      await user.click(await check('Unit A'));
      expect(answers.get('1')).toBe(sending);
      answer('1', { ...A, status: 'refunded' });
      expect(await screen.findByText('Refunded')).toBeInTheDocument();
    });

    it('a check answered while a question is open is said when it closes', async () => {
      payments = [A, { ...B, status: 'open' }];
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      await user.click(await screen.findByRole('button', { name: /^Refund .* to Unit B/ }));
      await screen.findByRole('alertdialog');
      answer('1', { ...A, status: 'refunded' });
      await waitFor(() => expect(screen.getAllByText('Refunded', { ignore: '[data-testid]' }).length).toBeGreaterThan(0));
      await user.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Refunded.*Ann/));
    });

    it('the same answer twice is said twice', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      answer('1', A);
      const region = screen.getByTestId('refund-announcement');
      await waitFor(() => expect(region).toHaveTextContent(/Refund under way.*Ann/));
      await user.click(await check('Unit A'));
      expect(region).toBeEmptyDOMElement();
      answer('1', A);
      await waitFor(() => expect(region).toHaveTextContent(/Refund under way.*Ann/));
    });

    it('two answers behind a question are both said when it closes', async () => {
      payments = [A, B, { ...base, id: 3, unitLabel: 'Unit C', status: 'open' }];
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      await user.click(await check('Unit B'));
      await user.click(await screen.findByRole('button', { name: /^Refund .* to Unit C/ }));
      await screen.findByRole('alertdialog');
      answer('1', { ...A, status: 'refunded' });
      await waitFor(() => expect(screen.getAllByText('Refunded')).toHaveLength(1));
      answer('2', { ...B, status: 'refunded' });
      await waitFor(() => expect(screen.getAllByText('Refunded')).toHaveLength(2));
      await user.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Ann.*Ben/));
    });

    it('a refetch that fails keeps the rows, and the checks still running on them', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      await user.click(await check('Unit B'));
      payments = 'error';
      answers.get('1')!(json(200, { data: A }));
      expect(await screen.findByText(/couldn't load the payments/)).toBeInTheDocument();
      expect(await check('Unit B')).toHaveTextContent('Checking');
      answers.get('2')!(json(200, { data: { ...B, status: 'refunded' } }));
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Ben/));
    });

    it('an error does not outlive the refund it was about', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      answers.get('1')!(json(503, { error: { code: 'X', message: "We couldn't reach Stripe." } }));
      await screen.findByText("We couldn't reach Stripe.");
      payments = [{ ...A, status: 'refunded' }, B];
      await user.click(await check('Unit B'));
      answer('2', B);
      await waitFor(() => expect(screen.queryByText("We couldn't reach Stripe.")).not.toBeInTheDocument());
    });

    it('the focus is not lost when another check takes the button away first', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit B'));
      await user.click(await check('Unit A'));
      // The server has already settled A; B's answer brings that news first.
      payments = [{ ...A, status: 'refunded' }, B];
      answer('2', B);
      await waitFor(() => expect(screen.queryByRole('button', { name: /refund to Unit A/ })).not.toBeInTheDocument());
      answers.get('1')!(json(200, { data: { ...A, status: 'refunded' } }));
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Ann/));
      expect(document.body).not.toHaveFocus();
    });

    it('a check error is gone for good once the row moved on, even if it comes back to pending', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      answers.get('1')!(json(503, { error: { code: 'X', message: 'no refund was started' } }));
      await screen.findByText('no refund was started');
      for (const status of ['failed', 'pending'] as const) {
        payments = [{ ...A, status }, B];
        await user.click(await check('Unit B'));
        answer('2', B);
        await waitFor(() => expect(screen.getAllByText(/^Refund (failed|under way)$/)).toHaveLength(2));
        await waitFor(() =>
          expect(screen.queryAllByText('Refund failed')).toHaveLength(status === 'failed' ? 1 : 0));
      }
      expect(screen.queryByText('no refund was started')).not.toBeInTheDocument();
    });

    it('a check that errors while its row settles is still said, and the focus kept', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      payments = [{ ...A, status: 'refunded' }, B];
      answers.get('1')!(json(503, { error: { code: 'X', message: "We couldn't reach Stripe." } }));
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent("couldn't reach Stripe"));
      expect(document.body).not.toHaveFocus();
    });

    it('a refund whose refetch fails still shows what the server answered', async () => {
      payments = [{ ...A, status: 'open' }];
      const user = userEvent.setup();
      show();
      await user.click(await screen.findByRole('button', { name: /^Refund .* to Unit A/ }));
      await user.click(await screen.findByRole('button', { name: 'Refund $250.00' }));
      payments = 'error';
      answers.get('1')!(json(200, { data: { ...A, status: 'refunded', refundedCents: 25_000 } }));
      expect(await screen.findByText('Refunded')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Refund .* to Unit A/ })).not.toBeInTheDocument();
    });

    it('the focus is not lost when the checked button goes away', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      answer('1', { ...A, status: 'refunded' });
      await waitFor(() => expect(screen.queryByRole('button', { name: /refund to Unit A/ })).not.toBeInTheDocument());
      expect(document.body).not.toHaveFocus();
    });

    it('and is left alone if the manager has moved on', async () => {
      const user = userEvent.setup();
      show();
      await user.click(await check('Unit A'));
      const other = await check('Unit B');
      other.focus();
      answer('1', { ...A, status: 'refunded' });
      await waitFor(() => expect(screen.getByTestId('refund-announcement')).toHaveTextContent(/Ann/));
      expect(other).toHaveFocus();
    });
  });

  it('a check that fails says so on its row', async () => {
    payments = [{ ...base, status: 'pending' }];
    onRefund = () => refusal(503, "We couldn't reach Stripe.");
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: /^Check with Stripe/ }));
    expect(await within(await row()).findByRole('alert')).toHaveTextContent("couldn't reach Stripe");
  });
});

describe('the automatic rule', () => {
  it('a property manager sees it and cannot change it', async () => {
    show();
    const toggle = await screen.findByRole('switch', { name: /duplicate payments automatically/i });
    expect(toggle).toBeDisabled();
    expect(screen.getByText(/Only the root manager can change this/)).toBeInTheDocument();
  });

  it('the root manager turns it on only after being told what it does', async () => {
    const user = userEvent.setup();
    show('root_manager');
    const toggle = await screen.findByRole('switch');
    await user.click(toggle);
    const dialog = await screen.findByRole('alertdialog');
    expect(sent).toEqual([]);
    expect(dialog).toHaveTextContent(/without anyone reviewing them/);
    expect(dialog).toHaveTextContent(/already listed are not affected/);
    expect(dialog).toHaveTextContent(/up to 60 days.*pay them twice/);
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
    expect(sent).toEqual([
      { method: 'PATCH', url: '/api/v1/payments/refund-rule', body: { communityId: 3, autoRefundDuplicates: true } },
    ]);
  });

  it('turning it off is asked too', async () => {
    rule = { autoRefundDuplicates: true };
    onRule = () => ({ status: 200, body: { data: { autoRefundDuplicates: false } } });
    const user = userEvent.setup();
    show('root_manager');
    await user.click(await screen.findByRole('switch'));
    await user.click(await screen.findByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(screen.getByRole('switch')).not.toBeChecked());
    expect(sent[0]!.body).toEqual({ communityId: 3, autoRefundDuplicates: false });
  });

  it('a change that failed does not move the switch', async () => {
    onRule = () => refusal(403, 'Only the root manager can change the automatic refund rule.');
    const user = userEvent.setup();
    show('root_manager');
    await user.click(await screen.findByRole('switch'));
    await user.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the root manager');
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(await screen.findByRole('switch')).not.toBeChecked();
  });

  it('a rule that could not be read is never shown as off', async () => {
    rule = 'error';
    show('root_manager');
    expect(await screen.findByText(/couldn't load the automatic refund rule/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('the list, the rule and the question pass axe', async () => {
    const user = userEvent.setup();
    const { container } = show('root_manager');
    await screen.findByRole('switch');
    await row();
    expect((await axe(container)).violations).toEqual([]);
    await user.click(within(await row()).getByRole('button'));
    expect((await axe(await screen.findByRole('alertdialog'))).violations).toEqual([]);
  });
});
