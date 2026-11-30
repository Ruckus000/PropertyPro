'use client';

import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';
import { useRecentPayments } from '@/hooks/use-finance';
import { Table } from '@/components/ui/table';
import { formatShortDate } from '@/lib/utils/format-date';

/* ─────── Helpers ─────── */

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

/* ─────── Component ─────── */

/**
 * Recent payments, newest first. Extracted verbatim from the old
 * finance-dashboard.tsx so the flat Payments switcher can place it on the
 * Overview view — the design prototype (pp-money.js) shows recent payments
 * on the overview rather than behind a tab of their own.
 *
 * Shares `useRecentPayments` with FinanceKpiRow's "Collected This Month", so
 * on the overview the two read one request.
 *
 * Four columns, no scroll: below `md` the Late fee column folds into a line under
 * Amount, and it is the only column that does.
 */
export function RecentPayments({ communityId }: { communityId: number }) {
  const { data: items, isLoading: loading, isError, refetch } = useRecentPayments(communityId);

  if (loading) {
    return (
      <Section>
        <SectionHeader title="Recent payments" />
        <div role="status" aria-busy="true" className="space-y-2 p-4">
          <span className="sr-only">Loading recent payments</span>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      </Section>
    );
  }

  // Ahead of the empty state: only a successful read can say nothing was paid.
  if (isError && (!items || items.length === 0)) {
    return (
      <Section>
        <SectionHeader title="Recent payments" />
        <SectionError
          message="We couldn't load recent payments. Please try again."
          onRetry={() => void refetch()}
        />
      </Section>
    );
  }

  if (!items || items.length === 0) {
    return (
      <Section>
        <SectionHeader title="Recent payments" />
        <p className="p-6 text-center text-sm text-content-tertiary">No payments received yet.</p>
      </Section>
    );
  }

  return (
    <Section>
      <SectionHeader title="Recent payments" />
      <Table className="min-w-full divide-y divide-edge">
        <thead className="bg-surface-page">
          <tr>
            <th className="px-4 py-2 text-left text-sm font-medium text-content-secondary">Unit</th>
            <th className="px-4 py-2 text-left text-sm font-medium text-content-secondary">Paid on</th>
            <th className="px-4 py-2 text-right text-sm font-medium text-content-secondary">Amount</th>
            <th className="hidden px-4 py-2 text-right text-sm font-medium text-content-secondary md:table-cell">Late fee</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-edge-subtle">
          {items.slice(0, 25).map((item) => (
            // Assessment and rent payments come from two tables, so their ids can match.
            <tr key={`${item.payableType}-${item.payableId}`} className="hover:bg-surface-hover">
              <td className="whitespace-nowrap px-4 py-2 text-base text-content">{item.unitLabel ?? `Unit #${item.unitId}`}</td>
              <td className="whitespace-nowrap px-4 py-2 text-base text-content-secondary">
                {item.paidAt ? formatShortDate(item.paidAt) : '-'}
              </td>
              <td className="whitespace-nowrap px-4 py-2 text-right text-base text-content">
                {formatCents(item.amountCents)}
                {item.lateFeeCents > 0 && (
                  <span className="block text-xs text-content-tertiary md:hidden">
                    Late fee {formatCents(item.lateFeeCents)}
                  </span>
                )}
              </td>
              <td className="hidden whitespace-nowrap px-4 py-2 text-right text-base text-content-tertiary md:table-cell">
                {item.lateFeeCents > 0 ? formatCents(item.lateFeeCents) : '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Section>
  );
}
