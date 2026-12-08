/**
 * `ChartTooltipContent` printed every value with `toLocaleString()`, so the
 * delinquency chart (money in cents, axis in dollars) showed 225,000 beside a
 * $2,250 axis. `valueFormatter` fixes the print while keeping the row's
 * indicator and label.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  // jsdom has no size, so the real container renders no children.
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { ChartContainer, ChartTooltipContent } from '@/components/ui/chart';
import { formatCents } from '@/components/pm/reports/ReportFrame';
import { delinquencyChartConfig } from '@/components/pm/reports/chart-configs';

const payload = [{ dataKey: 'days31_60', name: 'bucket31to60', value: 225000, payload: { fill: 'x' }, color: 'x' }];

function tooltip(props: Record<string, unknown> = {}) {
  render(
    <ChartContainer config={delinquencyChartConfig}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <ChartTooltipContent active payload={payload as any} {...props} />
    </ChartContainer>,
  );
}

afterEach(cleanup);

describe('ChartTooltipContent valueFormatter', () => {
  it('prints cents as dollars and keeps the series label', () => {
    tooltip({ valueFormatter: formatCents });
    expect(screen.getByText('$2,250')).toBeInTheDocument();
    expect(screen.getByText('31-60 days')).toBeInTheDocument();
    expect(screen.queryByText('225,000')).toBeNull();
  });

  it('without one, the value prints as before', () => {
    tooltip();
    expect(screen.getByText('225,000')).toBeInTheDocument();
  });

  it('formatCents is whole dollars from cents', () => {
    expect(formatCents(225000)).toBe('$2,250');
    expect(formatCents(0)).toBe('$0');
  });
});
