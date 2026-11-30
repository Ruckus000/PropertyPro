/**
 * Below md the ledger drops Unit and Description, the delinquency table drops
 * Owner / Days overdue, and recent payments drops Late fee. Each figure is
 * folded into a sub-line of a column that stays, so a phone reader loses none.
 * jsdom applies no media queries: these assert the sub-line exists and carries
 * the responsive class that hides it from md up.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ledger: vi.fn(),
  delinquency: vi.fn(),
  recent: vi.fn(),
}));
vi.mock('@/hooks/use-finance', () => ({
  useLedger: h.ledger,
  useDelinquency: h.delinquency,
  useRecentPayments: h.recent,
  useWaiveLateFees: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { LedgerTable } from '@/components/finance/ledger-table';
import { DelinquencyTable } from '@/components/finance/delinquency-table';
import { RecentPayments } from '@/components/finance/recent-payments';

describe('mobile sub-lines', () => {
  it('ledger: type, unit label and description sit under the date, hidden from md', () => {
    h.ledger.mockReturnValue({
      data: [{ id: 1, createdAt: '2026-03-01T00:00:00.000Z', entryType: 'payment', description: 'March assessment', unitId: 7, unitLabel: '7A', amountCents: -12500 }],
      isLoading: false,
    });
    render(<LedgerTable communityId={1} />);
    const sub = screen.getByTestId('ledger-subline');
    expect(sub).toHaveTextContent('Payment · 7A · March assessment');
    expect(sub).toHaveClass('md:hidden');
  });

  it('delinquency: owner under the unit (hidden from lg) and singular "1 day overdue"', () => {
    h.delinquency.mockReturnValue({
      data: [{ unitId: 7, unitLabel: '7A', ownerName: 'Dana Reyes', overdueAmountCents: 12500, daysOverdue: 1, lienEligible: true }],
      isLoading: false,
    });
    render(<DelinquencyTable communityId={1} />);
    const owner = screen.getByTestId('delinquency-owner');
    expect(owner).toHaveTextContent('Dana Reyes');
    expect(owner).toHaveClass('lg:hidden');
    const sub = screen.getByTestId('delinquency-subline');
    expect(sub).toHaveTextContent('1 day overdue · Lien eligible');
    expect(sub).not.toHaveTextContent('1 days');
  });

  it('recent payments: late fee folds under the amount, date only', () => {
    h.recent.mockReturnValue({
      data: [{ payableType: 'assessment_line_item', payableId: 1, unitId: 12, unitLabel: '12C', amountCents: 48500, lateFeeCents: 2500, dueDate: '2026-09-01', paidAt: '2026-09-03T14:00:00.000Z' }],
      isLoading: false,
    });
    render(<RecentPayments communityId={1} />);
    const folded = screen.getByText('Late fee $25.00');
    expect(folded).toHaveClass('md:hidden');
    const row = folded.closest('tr') as HTMLElement;
    expect(within(row).queryByText(/\d{1,2}:\d{2}/)).toBeNull();
  });
});
