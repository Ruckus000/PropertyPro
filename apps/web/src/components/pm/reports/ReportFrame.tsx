'use client';

/**
 * The frame every portfolio report shares: a band of three figures, the chart
 * section, then the table section. A report supplies what is in them as
 * functions of the loaded data; this owns the three states, so a failed or
 * loading read can never be drawn as a zero and a report cannot reach for data
 * that is not there.
 */
import type { ReactNode } from 'react';
import { KeyFigureBand, type KeyFigure } from '@propertypro/ui/components/shared/key-figure-band';
import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { ChartSkeleton } from '@/components/shared/chart-skeleton';
import { ChartEmptyState } from '@/components/shared/chart-empty-state';
import { CsvExportButton } from '@/components/shared/csv-export-button';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Button } from '@/components/ui/button';

interface ReportFrameProps<T> {
  isLoading: boolean;
  /** `undefined` after a failed read; the frame then shows the error and calls none of the functions below. */
  data: T | undefined;
  isError: boolean;
  /** `data` is the previous filters' read, shown while the new one loads. */
  isPlaceholderData?: boolean;
  onRetry: () => void;
  /** The three figure names, shown while loading so a skeleton says what it waits for. */
  figureLabels: [string, string, string];
  figures: (data: T) => KeyFigure[];
  chartTitle: string;
  /** The chart itself; `null` when there is nothing to plot. */
  chart: (data: T) => ReactNode | null;
  /** What the chart section says when there is nothing to plot; default is the filter-advice empty state. */
  emptyChart?: ReactNode;
  tableTitle: string;
  csv: (data: T) => { headers: string[]; rows: Record<string, unknown>[]; filename: string };
  table: (data: T) => ReactNode;
}

export function ReportFrame<T>({
  isLoading,
  data,
  isError,
  isPlaceholderData = false,
  onRetry,
  figureLabels,
  figures,
  chartTitle,
  chart,
  emptyChart,
  tableTitle,
  csv,
  table,
}: ReportFrameProps<T>) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-busy="true">
        <KeyFigureBand figures={figureLabels.map((label) => ({ label, state: 'loading' as const }))} />
        <Section>
          <SectionHeader title={chartTitle} />
          <div className="p-4">
            <ChartSkeleton />
          </div>
        </Section>
      </div>
    );
  }

  // No read has ever loaded: only the error. A refresh that failed after a good
  // read keeps the figures on screen under a warning (below).
  if (data === undefined) {
    return (
      <Section>
        <SectionError message="We couldn't load this report." onRetry={onRetry} />
      </Section>
    );
  }

  const csvSpec = csv(data);
  return (
    <div className="flex flex-col gap-5" aria-busy={isPlaceholderData || undefined}>
      {isError ? (
        <AlertBanner
          status="danger"
          title="We couldn't refresh this report."
          description="What you see may be out of date. Try again in a moment."
          action={
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          }
        />
      ) : isPlaceholderData ? (
        <p role="status" className="text-sm text-content-secondary">
          Updating for the new filters. The figures below are from the previous ones.
        </p>
      ) : null}
      <KeyFigureBand figures={figures(data)} />
      <Section>
        <SectionHeader title={chartTitle} />
        <div className="p-4">{chart(data) ?? emptyChart ?? <ChartEmptyState type="empty" />}</div>
      </Section>
      <Section>
        <SectionHeader
          title={tableTitle}
          action={<CsvExportButton headers={csvSpec.headers} rows={csvSpec.rows} filename={csvSpec.filename} />}
        />
        {table(data)}
      </Section>
    </div>
  );
}

/** A community's name over one line of the numbers that did not earn a column. */
export function CommunityCell({
  name,
  detail,
  phoneDetail,
}: {
  name: string;
  detail?: string;
  /** Numbers whose column is hidden below `sm`; shown as one more line there only. */
  phoneDetail?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="font-medium">{name}</div>
      {detail ? <div className="text-sm text-content-secondary">{detail}</div> : null}
      {phoneDetail ? <div className="text-sm text-content-secondary sm:hidden">{phoneDetail}</div> : null}
    </div>
  );
}

/** Whole dollars from cents. */
export function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** Dollars and cents, for a file someone adds up. On screen, `formatCents` rounds to whole dollars. */
export function formatCentsExact(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
