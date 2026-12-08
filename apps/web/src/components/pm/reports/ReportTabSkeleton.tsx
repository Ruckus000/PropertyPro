'use client';

import { KeyFigureBand } from '@propertypro/ui/components/shared/key-figure-band';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { ChartSkeleton } from '@/components/shared/chart-skeleton';

const FIGURES = [
  { label: 'Loading', state: 'loading' as const },
  { label: 'Loading', state: 'loading' as const },
  { label: 'Loading', state: 'loading' as const },
];

/** While a report's code downloads: the band and chart, in the report's own shape. */
export function ReportTabSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading report">
      <KeyFigureBand figures={FIGURES} />
      <Section>
        <SectionHeader title="Loading report" />
        <div className="p-4">
          <ChartSkeleton />
        </div>
      </Section>
    </div>
  );
}
