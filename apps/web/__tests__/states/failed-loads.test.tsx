/**
 * A read that failed must never look like good news.
 *
 * Each of these screens drew its empty state, or a zero, when the request
 * failed: "All units are current", "$0", "No denied-entry records yet". The
 * hooks are REAL and only `fetch` is stubbed, because the defect was components
 * not reading the hook's error; mocking the hook would mock the defect away.
 * Every screen also has a control case: an empty answer that SUCCEEDED still
 * reads as empty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

import { DelinquencyTable } from '@/components/finance/delinquency-table';
import { FinanceKpiRow } from '@/components/finance/finance-kpi-row';
import { LedgerTable } from '@/components/finance/ledger-table';
import { RecentPayments } from '@/components/finance/recent-payments';
import { DeniedVisitorsTab } from '@/components/visitors/DeniedVisitorsTab';

const fetchMock = vi.fn();
let fail: boolean;

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mount(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  fail = true;
  fetchMock.mockReset().mockImplementation(async (input: RequestInfo | URL) => {
    if (fail) return reply(500, { error: { code: 'INTERNAL_ERROR', message: 'boom' } });
    const url = String(input);
    // These two are paginated (double-wrapped).
    return url.includes('/visitors/denied') || url.includes('/delinquency')
      ? reply(200, { data: { data: [], pagination: { nextCursor: null, hasMore: false, pageSize: 50 } } })
      : reply(200, { data: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

const SCREENS: Array<{ name: string; ui: () => ReactNode; error: RegExp; empty: string }> = [
  {
    name: 'delinquency',
    ui: () => <DelinquencyTable communityId={42} />,
    error: /couldn't load delinquent units/i,
    empty: 'All units are current on their assessments.',
  },
  {
    name: 'ledger',
    ui: () => <LedgerTable communityId={42} />,
    error: /couldn't load the ledger/i,
    empty: 'No ledger entries found.',
  },
  {
    name: 'recent payments',
    ui: () => <RecentPayments communityId={42} />,
    error: /couldn't load recent payments/i,
    empty: 'No payments received yet.',
  },
  {
    name: 'denied list',
    ui: () => <DeniedVisitorsTab communityId={42} />,
    error: /couldn't load the denied list/i,
    empty: 'No denied-entry records yet.',
  },
];

describe.each(SCREENS)('$name', ({ ui, error, empty }) => {
  it('says the load failed, and does not claim there is nothing', async () => {
    mount(ui());
    expect(await screen.findByRole('alert')).toHaveTextContent(error);
    expect(screen.queryByText(empty)).toBeNull();
  });

  it('control: an empty answer still reads as empty', async () => {
    fail = false;
    mount(ui());
    expect(await screen.findByText(empty)).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('recovers when Try again succeeds', async () => {
    mount(ui());
    await screen.findByRole('alert');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(empty)).toBeVisible();
  });
});

it('the ledger offers no export of a list it could not read', async () => {
  mount(<LedgerTable communityId={42} />);
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: /export csv/i })).toBeNull();
});

describe('payments overview figures', () => {
  it('shows no figure, not $0 or 0, for a read that failed', async () => {
    mount(<FinanceKpiRow communityId={42} delinquencyEnabled />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load some of this month's figures/i);
    await waitFor(() => expect(screen.getAllByText('--')).toHaveLength(4));
    expect(screen.queryByText('$0')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('keeps the figures it has when only one read failed', async () => {
    fail = false;
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes('/delinquency') ? reply(500, { error: { code: 'X', message: 'boom' } }) : answer(input),
    );
    mount(<FinanceKpiRow communityId={42} delinquencyEnabled />);
    await screen.findByRole('alert');
    expect(screen.getAllByText('$0')).toHaveLength(2);
    expect(screen.getAllByText('--')).toHaveLength(2);
  });

  it('control: a real zero is still shown as zero', async () => {
    fail = false;
    mount(<FinanceKpiRow communityId={42} delinquencyEnabled />);
    await waitFor(() => expect(screen.getAllByText('$0')).toHaveLength(3));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
