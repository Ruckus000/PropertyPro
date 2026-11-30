/**
 * PaymentPortal Component Tests
 *
 * The payment portal is where board treasurers see their financial obligations.
 * Focuses on: money display accuracy, loading/error states, and empty state.
 */
import { describe, expect, it, vi, beforeEach, type Mock } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';

// ---------------------------------------------------------------------------
// Mock fetch
// ---------------------------------------------------------------------------

const mockFetch = vi.fn() as Mock;
vi.stubGlobal('fetch', mockFetch);
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => '/communities/42/payments',
  useSearchParams: () => new URLSearchParams('communityId=42'),
}));

// Mock format-date utility
vi.mock('@/lib/utils/format-date', () => ({
  formatDateOnly: (d: string) => d,
  formatShortDate: (d: string) => d,
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    Wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  };
}

function mockBothFetches(
  statementData: Record<string, unknown> | null,
  options: { error?: boolean; mode?: 'unit' | 'community' } = {},
) {
  const { error = false, mode } = options;
  if (error) {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: { message: 'Server error' } }),
    });
  } else {
    // First call is statement, second is fee-policy
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('fee-policy')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ data: { feePolicy: 'owner_pays' } }),
        });
      }
      if (statementData === null) {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: () => Promise.resolve({}),
        });
      }
      // As of B1 Slice 3, the canonical envelope is
      // `{ data: { mode, statement } }`. The legacy `{ data }` (no mode
      // wrapper) is still tolerated by `usePaymentStatement` for back-compat,
      // so the `mode === undefined` branch keeps the old single-wrap shape
      // to exercise that fallback.
      const body = mode
        ? { data: { mode, statement: statementData } }
        : { data: statementData };
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(body),
      });
    });
  }
}

async function importPaymentPortal() {
  const mod = await import('../../src/components/finance/payment-portal');
  return mod.PaymentPortal;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('open', vi.fn());
});

describe('PaymentPortal', () => {
  it('renders without crashing with valid props', async () => {
    mockBothFetches({
      lineItems: [],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    // Should render the component (either loading or content)
    await waitFor(() => {
      const bodyText = document.body.textContent || '';
      expect(bodyText.length).toBeGreaterThan(0);
    });
  });

  it('shows error state when statement API fails', async () => {
    mockBothFetches(null);

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    await waitFor(() => {
      const bodyText = document.body.textContent || '';
      expect(bodyText).toMatch(/failed|error|couldn't|unable|try again/i);
    }, { timeout: 10000 });
  });

  // R-4 (2026-11-11 empty-state audit): an owner with no linked unit got
  // "We couldn't load your payment data" and a Retry that could never succeed.
  describe('owner with no linked unit (403 NO_UNIT_ASSOCIATION)', () => {
    function mockStatement403(code: string | undefined) {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes('fee-policy')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: { feePolicy: 'owner_pays' } }),
          });
        }
        return Promise.resolve({
          ok: false,
          status: 403,
          json: () =>
            Promise.resolve({
              error: { message: 'No unit association found for this owner', ...(code ? { code } : {}) },
            }),
        });
      });
    }

    it('shows a calm not-linked state with a Contact management link, not an error', async () => {
      mockStatement403('NO_UNIT_ASSOCIATION');
      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();
      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="resident" paymentsEnabled={false} />
        </Wrapper>,
      );

      expect(await screen.findByText("Your account isn't linked to a unit yet")).toBeInTheDocument();
      expect(
        screen.getByText(/Payments are tracked per unit\. Once your manager links your account/),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Contact management' })).toHaveAttribute(
        'href',
        '/help/contact?communityId=42',
      );
      expect(screen.queryByText("We couldn't load your payment data.")).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    });

    it('keeps any other 403 an error with Retry', async () => {
      mockStatement403('FORBIDDEN');
      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();
      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="resident" paymentsEnabled={false} />
        </Wrapper>,
      );

      expect(await screen.findByText("We couldn't load your payment data.")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.queryByText("Your account isn't linked to a unit yet")).toBeNull();
    });
  });

  it('calculates total due from pending and overdue items', async () => {
    mockBothFetches({
      lineItems: [
        {
          id: 1,
          assessmentTitle: 'Monthly Maintenance',
          amountCents: 35000,
          lateFeeCents: 0,
          status: 'pending',
          dueDate: '2026-04-01',
          paidAt: null,
        },
        {
          id: 2,
          assessmentTitle: 'Special Assessment',
          amountCents: 50000,
          lateFeeCents: 2500,
          status: 'overdue',
          dueDate: '2026-02-01',
          paidAt: null,
        },
        {
          id: 3,
          assessmentTitle: 'January',
          amountCents: 35000,
          lateFeeCents: 0,
          status: 'paid',
          dueDate: '2026-01-01',
          paidAt: '2025-12-28',
        },
      ],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    // Total due = $350 + $500 + $25 late fee = $875 (paid items excluded)
    await waitFor(() => {
      const bodyText = document.body.textContent || '';
      expect(bodyText).toContain('875');
    }, { timeout: 10000 });
  });

  it('uses the server summary for Total due and the overdue count, not the listed rows', async () => {
    // The listed row alone would give $350 / 0 overdue. The summary covers items
    // the list does not show (e.g. capped), so it must win.
    mockBothFetches({
      lineItems: [
        {
          id: 1,
          assessmentTitle: 'Monthly Maintenance',
          amountCents: 35000,
          lateFeeCents: 0,
          status: 'pending',
          dueDate: '2026-04-01',
          paidAt: null,
        },
      ],
      summary: { totalDueCents: 1234500, overdueCount: 7, outstandingCount: 42 },
      paymentHistory: [],
      unitLabel: 'Unit 301',
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(document.body.textContent || '').toContain('Total Due$12,345.00');
    }, { timeout: 10000 });
    const bodyText = document.body.textContent || '';
    expect(bodyText).toContain('Overdue Items7');
    expect(bodyText).toContain('Upcoming42');
  });

  it('treats partially paid items as outstanding in upcoming totals', async () => {
    mockBothFetches({
      unitId: 301,
      balanceCents: 42500,
      ledgerEntries: [],
      lineItems: [
        {
          id: 10,
          assessmentId: 1001,
          unitId: 301,
          amountCents: 40000,
          lateFeeCents: 2500,
          status: 'partially_paid',
          dueDate: '2026-03-01',
          paidAt: null,
          paymentIntentId: null,
        },
        {
          id: 11,
          assessmentId: 1002,
          unitId: 301,
          amountCents: 35000,
          lateFeeCents: 0,
          status: 'paid',
          dueDate: '2026-02-01',
          paidAt: '2026-02-03',
          paymentIntentId: 'pi_123',
        },
      ],
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/partially paid/i)[0]).toBeInTheDocument();
      // Total due should include partially_paid row (400 + 25) and exclude paid rows.
      const bodyText = document.body.textContent || '';
      expect(bodyText).toContain('$425.00');
    }, { timeout: 10000 });
  });

  it('handles empty line items gracefully', async () => {
    mockBothFetches({
      lineItems: [],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="owner"
          paymentsEnabled={false}
        />
      </Wrapper>,
    );

    // Should render $0 or "no assessments" without crashing
    await waitFor(() => {
      const bodyText = document.body.textContent || '';
      expect(bodyText).toMatch(/\$0|no.*assessment|up to date|0\.00/i);
    }, { timeout: 10000 });
  });

  it('requires explicit unit selection for multi-unit users before loading data', async () => {
    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="resident"
          paymentsEnabled={false}
          actorUnits={[
            { id: 101, label: 'Unit 101' },
            { id: 202, label: 'Unit 202' },
          ]}
          requiresExplicitUnitSelection={true}
        />
      </Wrapper>,
    );

    expect(screen.getByText(/select a unit to continue/i)).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/payments/statement?'),
    );
  });

  it('passes selected unitId into statement fetch and export', async () => {
    mockBothFetches({
      unitId: 202,
      balanceCents: 0,
      ledgerEntries: [],
      lineItems: [],
    });

    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();
    const user = userEvent.setup();

    render(
      <Wrapper>
        <PaymentPortal
          communityId={42}
          userRole="resident"
          paymentsEnabled={false}
          unitId={202}
          actorUnits={[
            { id: 101, label: 'Unit 101' },
            { id: 202, label: 'Unit 202' },
          ]}
        />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/payments/statement?communityId=42&unitId=202'),
      );
    });

    const downloadButton = await screen.findByRole('button', { name: /download pdf/i });
    await user.click(downloadButton);
    expect(window.open).toHaveBeenCalledWith(
      '/api/v1/finance/export/statement?communityId=42&unitId=202',
      '_blank',
    );
  });

  describe('community mode (staff)', () => {
    it('renders a Unit column in upcoming + history tables', async () => {
      mockBothFetches(
        {
          balanceCents: 90000,
          ledgerEntries: [],
          lineItems: [
            {
              id: 501,
              assessmentId: 11,
              unitId: 101,
              unitNumber: '101',
              amountCents: 40000,
              lateFeeCents: 0,
              status: 'pending',
              dueDate: '2026-05-01',
              paidAt: null,
              paymentIntentId: null,
            },
            {
              id: 502,
              assessmentId: 12,
              unitId: 202,
              unitNumber: '202',
              amountCents: 50000,
              lateFeeCents: 0,
              status: 'overdue',
              dueDate: '2026-04-01',
              paidAt: null,
              paymentIntentId: null,
            },
          ],
        },
        { mode: 'community' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="pm_admin" mode="community" paymentsEnabled={false} />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByRole('columnheader', { name: /unit/i })).toBeInTheDocument();
      });

      /*
       * The whole header row, in order — not just "a Unit column exists".
       * Asserting one header cannot see a column being added, removed or
       * reordered around it, and `Unit` leading is the part that matters: it is
       * the only column whose presence is conditional in community mode.
       */
      expect(
        screen.getAllByRole('columnheader').map((cell) => cell.textContent),
      ).toEqual(['Unit', 'Due date', 'Status', 'Amount', 'Late fee', 'Total']);

      expect(screen.getByText('Unit 101')).toBeInTheDocument();
      expect(screen.getByText('Unit 202')).toBeInTheDocument();
    });

    it('names each row by the statement\'s unit label (building + number), not the unit id', async () => {
      mockBothFetches(
        {
          balanceCents: 40000,
          ledgerEntries: [],
          lineItems: [
            {
              id: 801,
              assessmentId: 31,
              unitId: 2,
              unitNumber: '1B',
              unitLabel: 'Bldg A • Unit 1B',
              amountCents: 40000,
              lateFeeCents: 0,
              status: 'pending',
              dueDate: '2026-05-01',
              paidAt: null,
              paymentIntentId: null,
            },
          ],
        },
        { mode: 'community' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="pm_admin" mode="community" paymentsEnabled={false} />
        </Wrapper>,
      );

      expect(await screen.findByText('Bldg A • Unit 1B')).toBeInTheDocument();
      expect(screen.queryByText('Unit #2')).not.toBeInTheDocument();
    });

    it('hides Pay Now in community mode EVEN WHEN payments are enabled', async () => {
      /*
       * `paymentsEnabled` is deliberately TRUE here, and must not be "tidied" to
       * false to match its siblings.
       *
       * `canPay = mode === 'unit' && paymentsEnabled` is a conjunction. With
       * both terms false this case was satisfied by either one, so it passed
       * even if the `mode === 'unit' &&` term were DELETED outright — it proved
       * nothing about the branch it is named for. Enabling payments makes
       * `mode` the sole false term, so the assertion now tests the community
       * gate and only the community gate.
       */
      mockBothFetches(
        {
          balanceCents: 40000,
          ledgerEntries: [],
          lineItems: [
            {
              id: 701,
              assessmentId: 21,
              unitId: 303,
              unitNumber: '303',
              amountCents: 40000,
              lateFeeCents: 0,
              status: 'pending',
              dueDate: '2026-05-01',
              paidAt: null,
              paymentIntentId: null,
            },
          ],
        },
        { mode: 'community' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="cam" mode="community" paymentsEnabled />
        </Wrapper>,
      );

      // Wait for the community balance to render so we know the data is mounted.
      await waitFor(() => {
        expect(screen.getByText(/community balance/i)).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /pay now/i })).not.toBeInTheDocument();
    });

    it.each([
      [true, 'shows'],
      [false, 'does not show'],
    ])('truncated=%s %s the "some items aren\'t listed" notice (roadmap 3.8)', async (truncated) => {
      mockBothFetches(
        { balanceCents: 0, ledgerEntries: [], lineItems: [], truncated },
        { mode: 'community' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="pm_admin" mode="community" paymentsEnabled={false} />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.queryByText(/all caught up/i)).toBeInTheDocument();
      });
      const notice = screen.queryByText("Some items aren't listed");
      if (truncated) {
        expect(notice).toBeInTheDocument();
      } else {
        expect(notice).not.toBeInTheDocument();
      }
    });

    it('renders empty-state card when the community has no activity', async () => {
      mockBothFetches(
        {
          balanceCents: 0,
          ledgerEntries: [],
          lineItems: [],
        },
        { mode: 'community' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="pm_admin" mode="community" paymentsEnabled={false} />
        </Wrapper>,
      );

      // The payload has no line items but is non-null — empty line items render
      // the "All caught up" tab-content fallback; confirm it is not the
      // literal `null` blank-page that used to happen for `!data`.
      await waitFor(() => {
        const bodyText = document.body.textContent || '';
        expect(bodyText.length).toBeGreaterThan(0);
      });
      // Explicit empty line-item copy still shows — we are NOT returning null.
      expect(screen.queryByText(/all caught up/i)).toBeInTheDocument();
    });

    it('renders empty-state card (not blank page) when data is null', async () => {
      // Backwards-compat: server returns `{ data: null }` — old behaviour was
      // `return null` which produced a blank page. New behaviour: empty-state.
      mockFetch.mockImplementation((url: string) => {
        if (url.includes('fee-policy')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: { feePolicy: 'owner_pays' } }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ data: { mode: 'community', statement: null } }),
        });
      });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="pm_admin" mode="community" paymentsEnabled={false} />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByText(/no payment activity yet for this community/i)).toBeInTheDocument();
      });
    });
  });

  describe('unit mode — regressions', () => {
    it('keeps the multi-unit resident picker behaviour', async () => {
      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="resident"
            paymentsEnabled={false}
            mode="unit"
            actorUnits={[
              { id: 101, label: 'Unit 101' },
              { id: 202, label: 'Unit 202' },
            ]}
            requiresExplicitUnitSelection={true}
          />
        </Wrapper>,
      );

      expect(screen.getByText(/select a unit to continue/i)).toBeInTheDocument();
      // The fetch should be suppressed while the picker is shown.
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/payments/statement?'),
      );
    });

    it('parses new `{ mode: "unit", data }` envelope transparently', async () => {
      mockBothFetches(
        {
          unitId: 303,
          balanceCents: 35000,
          ledgerEntries: [],
          /*
           * A REAL row, deliberately. With `lineItems: []` the table never
           * renders at all, so the "no Unit column" assertion below was
           * vacuously true — it would have passed even if `showUnitColumn`
           * were inverted. A row forces the header to render so the negative
           * is about the column, not about the table's existence.
           */
          lineItems: [
            {
              id: 91,
              assessmentTitle: 'Monthly Maintenance',
              amountCents: 35000,
              lateFeeCents: 0,
              status: 'pending',
              dueDate: '2026-05-01',
              paidAt: null,
            },
          ],
        },
        { mode: 'unit' },
      );

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="resident" mode="unit" unitId={303} paymentsEnabled={false} />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByText(/current balance/i)).toBeInTheDocument();
      });
      // The table is really on screen — otherwise the negative below is free.
      expect(screen.getByRole('columnheader', { name: /due date/i })).toBeInTheDocument();
      // …and it has no Unit column, because this is unit mode.
      expect(screen.queryByRole('columnheader', { name: /unit/i })).not.toBeInTheDocument();
    });
  });

  /*
   * The payments gate itself — `canPay = mode === 'unit' && paymentsEnabled`.
   *
   * Every case above passes `paymentsEnabled={false}`, which is honest (it is
   * the launch default for every community, per the F-15 legal gate) but left
   * the ENABLED render path covered by nothing at all. The two branches it
   * controls are the `Action` column header and the per-row `Pay Now` button.
   *
   * Nothing here changes production posture: `assessmentPaymentsEnabled` is
   * per-community DB state written only by the platform-admin console. This
   * puts the render path under test, not the feature into production.
   */
  describe('the payments gate', () => {
    const unpaidStatement = {
      lineItems: [
        {
          id: 11,
          assessmentTitle: 'Monthly Maintenance',
          amountCents: 40000,
          lateFeeCents: 0,
          status: 'pending',
          dueDate: '2026-05-01',
          paidAt: null,
        },
      ],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    };

    it('renders the Pay Now action when payments are enabled', async () => {
      mockBothFetches(unpaidStatement);

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="owner" paymentsEnabled />
        </Wrapper>,
      );

      // Presence, not a click: clicking mounts PaymentDialog, which imports
      // `loadStripe` and injects a real script tag under jsdom.
      expect(await screen.findByRole('button', { name: /pay now/i })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: /action/i })).toBeInTheDocument();
    });

    it('hides Pay Now when payments are disabled WITHOUT hiding the balance', async () => {
      /*
       * The F-15 contract, stated in the component's own docblock and asserted
       * by nothing until now: "the balance and history stay fully visible and
       * only the CHARGE affordance disappears — a resident must still be able to
       * see what they owe and how it was computed."
       *
       * Half of this case is therefore a NEGATIVE and half a POSITIVE. A test
       * that only checked the negative would pass just as happily against a
       * component that rendered nothing at all.
       */
      mockBothFetches(unpaidStatement);

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="owner" paymentsEnabled={false} />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByText(/current balance/i)).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /pay now/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: /action/i })).not.toBeInTheDocument();

      /*
       * …and what the resident owes is still on screen. The row renders the
       * amount and the total, not the assessment title, so $400.00 appears
       * twice — getAllByText, not getByText.
       */
      expect(screen.getAllByText(/\$400\.00/).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /payment history/i })).toBeInTheDocument();
    });
  });

  /*
   * The offline-payment guidance — what a resident is told when their community
   * has online payments switched off, which is the launch default for EVERY
   * community (F-15).
   *
   * Before this, that resident saw a balance, a due date and a late-fee column
   * with no Pay button and no explanation. The rest of the platform already
   * knew: the charge route 403s and `applyLateFees` refuses to accrue a penalty
   * "while the platform gives the resident no way to pay". The resident was the
   * only party not told.
   *
   * Half these cases are negatives. Each one is paired with a positive that
   * fails if the component rendered nothing at all — a suite of pure negatives
   * passes against a blank page.
   */
  describe('the offline-payment guidance', () => {
    const owedStatement = {
      lineItems: [
        {
          id: 21,
          assessmentTitle: 'Monthly Maintenance',
          amountCents: 40000,
          lateFeeCents: 0,
          status: 'pending',
          dueDate: '2026-05-01',
          paidAt: null,
        },
      ],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    };

    const settledStatement = {
      lineItems: [
        {
          id: 22,
          assessmentTitle: 'Monthly Maintenance',
          amountCents: 40000,
          lateFeeCents: 0,
          status: 'paid',
          dueDate: '2026-04-01',
          paidAt: '2026-04-02',
        },
      ],
      paymentHistory: [],
      unitLabel: 'Unit 301',
    };

    const CONTACT = {
      contactName: 'Sunset Management LLC',
      contactEmail: 'office@sunset.example',
      contactPhone: '(305) 555-0147',
    };

    it('tells a resident who owes money how to pay, naming the management contact', async () => {
      mockBothFetches(owedStatement, { mode: 'unit' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="owner"
            mode="unit"
            unitId={303}
            paymentsEnabled={false}
            managementContact={CONTACT}
          />
        </Wrapper>,
      );

      expect(
        await screen.findByText(/online payments aren't available for this community/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/contact sunset management llc to arrange payment/i)).toBeInTheDocument();
      // The body names no figure on the page: "the balance above" pointed at the
      // ledger-based Current Balance card, which can read $0.00 while line items
      // make Total Due non-zero, so the banner could contradict the screen.
      expect(
        screen.getByText(/contact sunset management llc to arrange payment/i),
      ).toHaveTextContent(/^Contact Sunset Management LLC to arrange payment\./);
      expect(screen.queryByText(/balance above/i)).not.toBeInTheDocument();
      // This resident owes money (possibly overdue), so the banner must not read
      // as "you're paid up" — it said "Your balance is current" until 2026-11-21.
      expect(screen.queryByText(/balance is current/i)).not.toBeInTheDocument();

      // The contact details are actionable, not decorative.
      expect(screen.getByRole('link', { name: CONTACT.contactEmail })).toHaveAttribute(
        'href',
        'mailto:office@sunset.example',
      );
      // Punctuation is stripped for the `tel:` href; the label keeps it.
      expect(screen.getByRole('link', { name: CONTACT.contactPhone })).toHaveAttribute(
        'href',
        'tel:3055550147',
      );
      expect(screen.getByRole('link', { name: /management contact/i })).toHaveAttribute(
        'href',
        '/help/contact?communityId=42',
      );
    });

    it('falls back to generic copy when the community has no contact configured', async () => {
      mockBothFetches(owedStatement, { mode: 'unit' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="owner"
            mode="unit"
            unitId={303}
            paymentsEnabled={false}
            managementContact={null}
          />
        </Wrapper>,
      );

      expect(
        await screen.findByText(/contact your management team to arrange payment/i),
      ).toBeInTheDocument();
      // No contact rows to render — but the escape hatch to the contact page
      // survives, because that page is where an admin is told to add them.
      expect(screen.queryByRole('link', { name: /@/ })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: /management contact/i })).toBeInTheDocument();
    });

    it('renders an unusable phone number as text rather than a dead tel: link', async () => {
      /*
       * `contact_phone` is free text from an admin form with no format
       * validation, so "call the office" is a value this can receive. Stripping
       * it to dialable characters leaves nothing, and `href="tel:"` is a link
       * that silently does nothing when tapped.
       */
      mockBothFetches(owedStatement, { mode: 'unit' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="owner"
            mode="unit"
            unitId={303}
            paymentsEnabled={false}
            managementContact={{
              contactName: null,
              contactEmail: null,
              contactPhone: 'call the office',
            }}
          />
        </Wrapper>,
      );

      // Present…
      expect(await screen.findByText('call the office')).toBeInTheDocument();
      // …and not a link.
      expect(screen.queryByRole('link', { name: 'call the office' })).not.toBeInTheDocument();
    });

    it('stays out of the way when payments are enabled', async () => {
      mockBothFetches(owedStatement, { mode: 'unit' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="owner"
            mode="unit"
            unitId={303}
            paymentsEnabled
            managementContact={CONTACT}
          />
        </Wrapper>,
      );

      // The positive that makes the negative mean something: this render DID
      // reach the payable table.
      expect(await screen.findByRole('button', { name: /pay now/i })).toBeInTheDocument();
      expect(
        screen.queryByText(/online payments aren't available for this community/i),
      ).not.toBeInTheDocument();
    });

    it('stays out of the way when the resident owes nothing', async () => {
      mockBothFetches(settledStatement, { mode: 'unit' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="owner"
            mode="unit"
            unitId={303}
            paymentsEnabled={false}
            managementContact={CONTACT}
          />
        </Wrapper>,
      );

      // Payments are OFF here, so only the empty balance suppresses the banner.
      expect(await screen.findByText(/all caught up!/i)).toBeInTheDocument();
      expect(
        screen.queryByText(/online payments aren't available for this community/i),
      ).not.toBeInTheDocument();
    });

    it('stays out of the way for staff reading the whole community ledger', async () => {
      /*
       * Community mode is a manager looking at someone else's balance. They are
       * not the person who needs to know where to send a cheque, and they are
       * the ones who would answer the call.
       */
      mockBothFetches(owedStatement, { mode: 'community' });

      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();

      render(
        <Wrapper>
          <PaymentPortal
            communityId={42}
            userRole="pm_admin"
            mode="community"
            paymentsEnabled={false}
            managementContact={CONTACT}
          />
        </Wrapper>,
      );

      // Reached the ledger — the same unpaid row that triggers the banner in
      // unit mode is on screen here.
      expect(await screen.findByText(/community balance/i)).toBeInTheDocument();
      expect(
        screen.queryByText(/online payments aren't available for this community/i),
      ).not.toBeInTheDocument();
    });
  });
});

// The dialog's Stripe bundle loads on demand; a stub stands in for it here.
vi.mock('../../src/components/finance/payment-dialog', () => ({
  PaymentDialog: ({ lineItem }: { lineItem: { id: number } }) => (
    <p>Form for charge {lineItem.id}</p>
  ),
}));

describe('PaymentPortal rows below md and the lazy dialog', () => {
  const rows = [
    { id: 1, assessmentId: 1, unitId: 301, amountCents: 35000, lateFeeCents: 0, status: 'pending', dueDate: '2026-04-01', paidAt: null, paymentIntentId: null },
    { id: 2, assessmentId: 2, unitId: 301, amountCents: 50000, lateFeeCents: 2500, status: 'overdue', dueDate: '2026-02-01', paidAt: null, paymentIntentId: null },
    { id: 3, assessmentId: 3, unitId: 301, amountCents: 40000, lateFeeCents: 0, status: 'partially_paid', dueDate: '2026-03-01', paidAt: null, paymentIntentId: null },
    { id: 4, assessmentId: 4, unitId: 301, amountCents: 35000, lateFeeCents: 0, status: 'paid', dueDate: '2026-01-01', paidAt: '2025-12-28', paymentIntentId: 'pi_1' },
  ];

  async function renderPortal(paymentsEnabled = true) {
    mockBothFetches({ unitId: 301, balanceCents: 0, ledgerEntries: [], lineItems: rows });
    const PaymentPortal = await importPaymentPortal();
    const { Wrapper } = createWrapper();
    render(
      <Wrapper>
        <PaymentPortal communityId={42} userRole="owner" paymentsEnabled={paymentsEnabled} />
      </Wrapper>,
    );
    await screen.findAllByRole('button', { name: 'Pay Now' });
  }

  it('shows the amount alone when there is no late fee, and "+ late fee" when there is', async () => {
    await renderPortal();
    const subLines = Array.from(document.querySelectorAll('span.md\\:hidden')).map((el) => el.textContent);
    expect(subLines).toContain('$350.00');
    expect(subLines).toContain('$500.00 + $25.00 late fee');
  });

  it('puts a status word in each upcoming row\'s sub-line', async () => {
    await renderPortal();
    const words = Array.from(document.querySelectorAll('tbody span.md\\:hidden'))
      .map((el) => el.textContent)
      .filter((t) => /^(Pending|Overdue|Partially paid)$/.test(t ?? ''));
    expect(words).toEqual(['Pending', 'Overdue', 'Partially paid']);
  });

  it('hides the Status column below md in Upcoming', async () => {
    await renderPortal();
    const statusHeader = screen.getAllByRole('columnheader').find((h) => h.textContent === 'Status');
    expect(statusHeader?.className).toContain('hidden md:table-cell');
  });

  it('shows "Paid <date>" under the due date in History', async () => {
    await renderPortal();
    await userEvent.click(screen.getByRole('button', { name: /payment history/i }));
    const sub = document.querySelector('tbody span.md\\:hidden');
    expect(sub?.textContent).toBe('Paid2025-12-28');
  });

  it('opens the payment dialog after the lazy chunk resolves', async () => {
    await renderPortal();
    await userEvent.click(screen.getAllByRole('button', { name: 'Pay Now' })[0]!);
    expect(await screen.findByText('Form for charge 1', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Make Payment' })).toBeInTheDocument();
  });

  describe('a charge whose payment is clearing', () => {
    const outstanding = (id: number, status: string, paymentProcessing?: boolean) => ({
      id, assessmentId: id, unitId: 301, amountCents: 35000, lateFeeCents: 0, status, dueDate: `2026-0${id}-01`,
      paidAt: null, paymentIntentId: `pi_${id}`, ...(paymentProcessing === undefined ? {} : { paymentProcessing }),
    });

    async function renderRows(lineItems: unknown[], paymentsEnabled = true) {
      mockBothFetches({ unitId: 301, balanceCents: 0, ledgerEntries: [], lineItems }, { mode: 'unit' });
      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();
      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="owner" paymentsEnabled={paymentsEnabled} />
        </Wrapper>,
      );
      await screen.findByRole('columnheader', { name: 'Due date' });
      return (dueDate: string) => within(screen.getByText(dueDate).closest('tr') as HTMLElement);
    }

    it('says "Payment processing" instead of Pay Now, on that row only', async () => {
      const row = await renderRows([
        outstanding(1, 'overdue', true),
        outstanding(2, 'overdue', false),
        outstanding(3, 'pending'),
      ]);

      expect(row('2026-01-01').getByText('Payment processing')).toBeInTheDocument();
      expect(row('2026-01-01').queryByRole('button')).toBeNull();
      for (const other of ['2026-02-01', '2026-03-01']) {
        expect(row(other).getByRole('button', { name: 'Pay Now' })).toBeInTheDocument();
        expect(row(other).queryByText('Payment processing')).toBeNull();
      }
    });

    it('keeps the charge\'s own status: it is owed until the payment clears', async () => {
      const row = await renderRows([outstanding(1, 'overdue', true)]);
      expect(row('2026-01-01').getByText('Payment processing')).toBeInTheDocument();
      // Once in the Status column, once in the phone sub-line.
      expect(row('2026-01-01').getAllByText('Overdue')).toHaveLength(2);
    });

    it('says so when online payments have since been switched off, and still offers no Pay Now', async () => {
      const row = await renderRows([outstanding(1, 'pending', true), outstanding(2, 'pending', false)], false);
      expect(row('2026-01-01').getByText('Payment processing')).toBeInTheDocument();
      expect(row('2026-02-01').queryByText('Payment processing')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Pay Now' })).toBeNull();
      // One cell per heading on every row, or the columns slide.
      const headings = screen.getAllByRole('columnheader').length;
      expect(row('2026-01-01').getAllByRole('cell')).toHaveLength(headings);
      expect(row('2026-02-01').getAllByRole('cell')).toHaveLength(headings);
    });

    it('asks a resident to arrange payment only while some charge is not already being paid', async () => {
      const guidance = () => screen.queryByText(/online payments aren't available/i);
      await renderRows([outstanding(1, 'overdue', true), outstanding(2, 'pending', true)], false);
      expect(screen.getAllByText('Payment processing')).toHaveLength(2);
      expect(guidance()).toBeNull();

      cleanup();
      await renderRows([outstanding(1, 'overdue', true), outstanding(2, 'pending', false)], false);
      expect(guidance()).toBeInTheDocument();
    });

    it('still asks when charges that are not listed are owed', async () => {
      mockBothFetches(
        {
          unitId: 301, balanceCents: 0, ledgerEntries: [], lineItems: [outstanding(1, 'overdue', true)],
          summary: { totalDueCents: 70000, overdueCount: 1, outstandingCount: 2 }, truncated: true,
        },
        { mode: 'unit' },
      );
      const PaymentPortal = await importPaymentPortal();
      const { Wrapper } = createWrapper();
      render(
        <Wrapper>
          <PaymentPortal communityId={42} userRole="owner" paymentsEnabled={false} />
        </Wrapper>,
      );
      expect(await screen.findByText(/online payments aren't available/i)).toBeInTheDocument();
    });
  });
});
