'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@/components/shared/data-table-types';
import { Section, SectionError } from '@propertypro/ui/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/shared/data-table';
import { CsvExportButton } from '@/components/shared/csv-export-button';
import { useLedger, type LedgerEntry, type LedgerFilters } from '@/hooks/use-finance';
import { cn } from '@/lib/utils';
import { formatShortDate } from '@/lib/utils/format-date';

/* ─────── Helpers ─────── */

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

const ENTRY_TYPE_BADGE_CLASSES: Record<string, string> = {
  assessment: 'bg-interactive-muted text-content-link border-status-info-border',
  payment: 'bg-status-success-bg text-status-success border-status-success-border',
  refund: 'bg-status-warning-bg text-status-warning border-status-warning-border',
  fine: 'bg-status-danger-bg text-status-danger border-status-danger-border',
  fee: 'bg-status-warning-bg text-status-warning border-status-warning-border',
  adjustment: 'bg-surface-muted text-content border-edge',
};

const ENTRY_TYPE_OPTIONS = [
  { value: '', label: 'All Types' },
  { value: 'assessment', label: 'Assessments' },
  { value: 'payment', label: 'Payments' },
  { value: 'refund', label: 'Refunds' },
  { value: 'fine', label: 'Fines' },
  { value: 'fee', label: 'Fees' },
  { value: 'adjustment', label: 'Adjustments' },
];

/* ─────── Columns ─────── */

const columns: ColumnDef<LedgerEntry, unknown>[] = [
  {
    accessorKey: 'createdAt',
    header: 'Date',
    cell: ({ row }) => {
      const unit = row.original.unitLabel
        ? row.original.unitLabel
        : row.original.unitId
          ? `Unit #${row.original.unitId}`
          : null;
      const type = row.original.entryType.charAt(0).toUpperCase() + row.original.entryType.slice(1);
      const subLine = [type, unit, row.original.description].filter(Boolean).join(' · ');
      return (
        <div>
          <span className="whitespace-nowrap text-sm text-content-secondary">
            {formatShortDate(row.original.createdAt)}
          </span>
          {/* Type, Unit and Description drop out below md; their figures live here. */}
          {subLine ? (
            <p data-testid="ledger-subline" className="text-xs text-content-secondary md:hidden">
              {subLine}
            </p>
          ) : null}
        </div>
      );
    },
  },
  {
    accessorKey: 'entryType',
    header: 'Type',
    meta: { hideBelow: 'md' },
    cell: ({ row }) => {
      const type = row.original.entryType;
      return (
        <Badge
          variant="outline"
          className={cn(
            'capitalize',
            ENTRY_TYPE_BADGE_CLASSES[type] ?? 'bg-surface-muted text-content-secondary',
          )}
        >
          {type}
        </Badge>
      );
    },
  },
  {
    accessorKey: 'description',
    header: 'Description',
    meta: { hideBelow: 'md' },
    cell: ({ row }) => (
      <span className="block max-w-xs truncate text-sm">
        {row.original.description}
      </span>
    ),
  },
  {
    accessorKey: 'unitId',
    header: 'Unit',
    meta: { hideBelow: 'md' },
    cell: ({ row }) => (
      <span className="text-sm text-content-secondary">
        {row.original.unitLabel
          ? row.original.unitLabel
          : row.original.unitId
            ? `Unit #${row.original.unitId}`
            : '-'}
      </span>
    ),
  },
  {
    accessorKey: 'amountCents',
    header: () => <div className="text-right">Amount</div>,
    cell: ({ row }) => {
      const cents = row.original.amountCents;
      const isPositive = cents >= 0;
      return (
        <div
          className={cn(
            'whitespace-nowrap text-right text-sm font-medium',
            isPositive ? 'text-status-danger' : 'text-status-success',
          )}
        >
          {isPositive ? '+' : ''}
          {formatCents(Math.abs(cents))}
        </div>
      );
    },
  },
];

/* ─────── Component ─────── */

interface LedgerTableProps {
  communityId: number;
  /** Narrow to one unit (from `?unitId=`); `onShowAllUnits` clears it. */
  unitId?: number;
  onShowAllUnits?: () => void;
}

export function LedgerTable({ communityId, unitId, onShowAllUnits }: LedgerTableProps) {
  const [entryType, setEntryType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const filters: LedgerFilters = useMemo(
    () => ({
      entryType: entryType || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      unitId,
    }),
    [entryType, startDate, endDate, unitId],
  );

  const { data: entries, isLoading, isError, refetch } = useLedger(communityId, filters);
  // A failed read leaves no rows; that must not read as (or export as) an empty ledger.
  const loadFailed = isError && (entries ?? []).length === 0;

  // Build CSV export rows
  const csvRows = useMemo(
    () =>
      (entries ?? []).map((e) => ({
        Date: formatShortDate(e.createdAt),
        Type: e.entryType,
        Description: e.description,
        Unit: e.unitLabel ?? (e.unitId ? `Unit #${e.unitId}` : ''),
        Amount: formatCents(e.amountCents),
      })),
    [entries],
  );

  return (
    <Section>
      {/* Filters + Export */}
      <div className="flex flex-wrap items-center gap-3 border-b border-edge px-4 py-3">
        {unitId !== undefined ? (
          <span className="inline-flex min-h-11 items-center md:min-h-0 md:h-9 gap-2 rounded-md border border-edge bg-surface-subtle px-3 text-sm text-content">
            {entries?.[0]?.unitLabel ?? 'One unit'} only
            {onShowAllUnits ? (
              <button
                type="button"
                onClick={onShowAllUnits}
                className="min-h-11 font-medium text-content-link underline-offset-2 md:min-h-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                Show all units
              </button>
            ) : null}
          </span>
        ) : null}
        <select
          aria-label="Entry type"
          value={entryType}
          onChange={(e) => setEntryType(e.target.value)}
          className="h-11 rounded-md border border-edge-control bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 md:h-9"
        >
          {ENTRY_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="flex w-full items-center gap-2 md:w-auto">
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          aria-label="Start date"
          className="h-11 min-w-0 flex-1 rounded-md border border-edge-control bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 md:h-9 md:flex-none"
        />
        <span className="text-sm text-content-secondary">to</span>
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          aria-label="End date"
          className="h-11 min-w-0 flex-1 rounded-md border border-edge-control bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 md:h-9 md:flex-none"
        />
        </div>

        <div className="ml-auto">
          {loadFailed ? null : (
            <CsvExportButton
              headers={['Date', 'Type', 'Description', 'Unit', 'Amount']}
              rows={csvRows}
              filename={`ledger-${communityId}`}
            />
          )}
        </div>
      </div>

      {loadFailed ? (
        <SectionError
          message="We couldn't load the ledger. Please try again."
          onRetry={() => void refetch()}
        />
      ) : (
        <DataTable
          bare
          columns={columns}
          data={entries ?? []}
          isLoading={isLoading}
          emptyMessage="No ledger entries found."
        />
      )}
    </Section>
  );
}
