'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@/components/shared/data-table-types';
import { Section, SectionError, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/shared/data-table';
import {
  useDelinquency,
  useWaiveLateFees,
  type DelinquentUnit,
} from '@/hooks/use-finance';
import { cn } from '@/lib/utils';

/* ─────── Helpers ─────── */

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

/* ─────── Component ─────── */

interface DelinquencyTableProps {
  communityId: number;
}

export function DelinquencyTable({ communityId }: DelinquencyTableProps) {
  const { data: rawUnits, isLoading, isError, refetch } = useDelinquency(communityId);
  const waiveMutation = useWaiveLateFees(communityId);
  const [confirmUnitId, setConfirmUnitId] = useState<number | null>(null);
  const [errorUnitId, setErrorUnitId] = useState<number | null>(null);

  const units = useMemo(
    () =>
      [...(rawUnits ?? [])].sort(
        (a, b) => b.overdueAmountCents - a.overdueAmountCents,
      ),
    [rawUnits],
  );

  const columns = useMemo<ColumnDef<DelinquentUnit, unknown>[]>(
    () => [
      {
        accessorKey: 'unitId',
        header: 'Unit',
        cell: ({ row }) => (
          <div>
            <span className="text-sm font-medium">
              {row.original.unitLabel ?? `Unit #${row.original.unitId}`}
            </span>
            {/* The two figures that drop out below md live under the unit. */}
            {row.original.ownerName ? (
              <p data-testid="delinquency-owner" className="text-xs text-content-secondary lg:hidden">
                {row.original.ownerName}
              </p>
            ) : null}
            <p data-testid="delinquency-subline" className="text-xs text-content-secondary md:hidden">
              {row.original.daysOverdue} {row.original.daysOverdue === 1 ? 'day' : 'days'} overdue
              {row.original.lienEligible ? ' · Lien eligible' : ''}
            </p>
          </div>
        ),
      },
      {
        accessorKey: 'ownerName',
        header: 'Owner / Resident',
        meta: { hideBelow: 'lg' },
        cell: ({ row }) => (
          <span className="text-sm text-content-secondary">
            {row.original.ownerName ?? '-'}
          </span>
        ),
      },
      {
        accessorKey: 'overdueAmountCents',
        header: 'Overdue',
        cell: ({ row }) => (
          <span className="text-sm font-medium">
            {formatCents(row.original.overdueAmountCents)}
          </span>
        ),
      },
      {
        accessorKey: 'daysOverdue',
        header: 'Days overdue',
        meta: { hideBelow: 'md' },
        cell: ({ row }) => (
          <span className="text-sm">{row.original.daysOverdue}</span>
        ),
      },
      {
        accessorKey: 'lienEligible',
        header: 'Lien eligible',
        meta: { hideBelow: 'md' },
        cell: ({ row }) =>
          row.original.lienEligible ? (
            <Badge variant="destructive" className="text-xs">
              Yes
            </Badge>
          ) : (
            <span className="text-xs text-content-secondary">No</span>
          ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const unitId = row.original.unitId;
          const isConfirming = confirmUnitId === unitId;

          return (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {errorUnitId === unitId && !isConfirming && (
                <span role="alert" className="text-xs text-status-danger">
                  Couldn&apos;t waive. Try again.
                </span>
              )}
              {isConfirming ? (
                <>
                  <button
                    type="button"
                    disabled={waiveMutation.isPending}
                    onClick={() => {
                      waiveMutation.mutate(unitId, {
                        onSuccess: () => {
                          setErrorUnitId(null);
                          setConfirmUnitId(null);
                        },
                        onError: () => {
                          setErrorUnitId(unitId);
                          setConfirmUnitId(null);
                        },
                      });
                    }}
                    className="rounded-md bg-interactive min-h-11 px-2.5 py-1 text-xs font-medium md:min-h-0 text-white hover:bg-interactive-hover disabled:opacity-50"
                  >
                    Confirm waive
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmUnitId(null)}
                    className="rounded-md border border-edge bg-surface-card min-h-11 px-2.5 py-1 text-xs font-medium md:min-h-0 hover:bg-accent"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={waiveMutation.isPending}
                  onClick={() => {
                    setErrorUnitId(null);
                    setConfirmUnitId(unitId);
                  }}
                  className={cn(
                    'rounded-md border border-edge bg-surface-card min-h-11 px-2.5 py-1 text-xs font-medium md:min-h-0',
                    'hover:bg-accent hover:text-content disabled:opacity-50',
                  )}
                >
                  Waive Late Fees
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [confirmUnitId, errorUnitId, waiveMutation],
  );

  // Ahead of the empty state: a failed read also leaves `units` empty, and "all
  // units are current" is a claim only a successful read can support.
  if (isError && units.length === 0) {
    return (
      <Section>
        <SectionError
          message="We couldn't load delinquent units, so this is not a sign that every unit is current. Please try again."
          onRetry={() => void refetch()}
        />
      </Section>
    );
  }

  if (!isLoading && units.length === 0) {
    return (
      <Section>
        <SectionFirstRun
          headingLevel={2}
          title="No delinquent units"
          description="All units are current on their assessments."
        />
      </Section>
    );
  }

  return (
    <Section>
      <DataTable
        bare
        columns={columns}
        data={units}
        isLoading={isLoading}
        emptyMessage="No delinquent units."
      />
    </Section>
  );
}
