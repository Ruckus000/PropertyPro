'use client';

import { KeyFigureBand } from '@propertypro/ui/components/shared/key-figure-band';
import { Section } from '@propertypro/ui/components/shared/section';
import { ChartSkeleton } from '@/components/shared/chart-skeleton';

/**
 * While a report's code downloads: its band (with the figure names it will
 * show) and a chart block, in the report's own shape.
 */
export function ReportTabSkeleton({ figureLabels }: { figureLabels: [string, string, string] }) {
  return (
    <div className="flex flex-col gap-5" role="status" aria-busy="true" aria-label="Loading report">
      <KeyFigureBand figures={figureLabels.map((label) => ({ label, state: 'loading' as const }))} />
      <Section>
        <div className="p-4">
          <ChartSkeleton />
        </div>
      </Section>
    </div>
  );
}
