'use client';

/**
 * The frame every portfolio report shares: a band of three figures, the chart
 * section, then the table section. A report supplies what is in them; this owns
 * the three states, so a failed or loading read can never be drawn as a zero.
 */
import type { ReactNode } from 'react';
import { KeyFigureBand, type KeyFigure } from '@propertypro/ui/components/shared/key-figure-band';
import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { ChartSkeleton } from '@/components/shared/chart-skeleton';
import { ChartEmptyState } from '@/components/shared/chart-empty-state';
import { CsvExportButton } from '@/components/shared/csv-export-button';

interface ReportFrameProps {
  isLoading: boolean;
  /** A failed read, or no data to draw. */
  failed: boolean;
  onRetry: () => void;
  /** Three figures; read only once the report has loaded. */
  figures: () => KeyFigure[];
  /** The three figure names, shown while loading so a skeleton says what it is waiting for. */
  figureLabels: [string, string, string];
  chartTitle: string;
  /** The chart itself; `null` when there is nothing to plot. */
  chart: ReactNode | null;
  tableTitle: string;
  csv: { headers: string[]; rows: Record<string, unknown>[]; filename: string };
  table: ReactNode;
}

export function ReportFrame({
  isLoading,
  failed,
  onRetry,
  figures,
  figureLabels,
  chartTitle,
  chart,
  tableTitle,
  csv,
  table,
}: ReportFrameProps) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-5" aria-busy="true">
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

  if (failed) {
    return (
      <Section>
        <SectionError message="We couldn't load this report." onRetry={onRetry} />
      </Section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <KeyFigureBand figures={figures()} />
      <Section>
        <SectionHeader title={chartTitle} />
        <div className="p-4">{chart ?? <ChartEmptyState type="empty" />}</div>
      </Section>
      <Section>
        <SectionHeader
          title={tableTitle}
          action={<CsvExportButton headers={csv.headers} rows={csv.rows} filename={csv.filename} />}
        />
        {table}
      </Section>
    </div>
  );
}

/** A community's name over one line of the numbers that did not earn a column. */
export function CommunityCell({ name, detail }: { name: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <div className="font-medium">{name}</div>
      {detail ? <div className="text-sm text-content-secondary">{detail}</div> : null}
    </div>
  );
}
