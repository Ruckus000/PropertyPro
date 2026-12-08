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

import { ChartContainer, ChartLegendContent, ChartTooltipContent } from '@/components/ui/chart';
import { formatCents } from '@/components/pm/reports/ReportFrame';
import { delinquencyChartConfig } from '@/components/pm/reports/chart-configs';

const payload = [{ dataKey: 'days31_60', name: 'days31_60', value: 225000, payload: { fill: 'x' }, color: 'x' }];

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
    // The tooltip also headlines its first item's label, so there can be two.
    expect(screen.getAllByText('31-60 days').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('225,000')).toBeNull();
  });

  it('without one, the value prints as before', () => {
    tooltip();
    expect(screen.getByText('225,000')).toBeInTheDocument();
  });

  it('a zero value still goes through the formatter ($0, not 0)', () => {
    render(
      <ChartContainer config={delinquencyChartConfig}>
        <ChartTooltipContent
          active
          payload={[{ dataKey: 'current0_30', name: 'current0_30', value: 0, payload: {}, color: 'x' }] as never}
          valueFormatter={formatCents}
        />
      </ChartContainer>,
    );
    expect(screen.getByText('$0')).toBeInTheDocument();
  });

  it('without a formatter a zero prints exactly as before (a bare 0)', () => {
    render(
      <ChartContainer config={delinquencyChartConfig}>
        <ChartTooltipContent
          active
          payload={[{ dataKey: 'current0_30', name: 'current0_30', value: 0, payload: {}, color: 'x' }] as never}
        />
      </ChartContainer>,
    );
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.queryByText('$0')).toBeNull();
  });

  it('legend and tooltip name each delinquency bucket by the Bar dataKey', () => {
    const keys = ['current0_30', 'days31_60', 'days61_90', 'days90Plus'];
    const labels = ['0-30 days', '31-60 days', '61-90 days', '90+ days'];
    render(
      <ChartContainer config={delinquencyChartConfig}>
        <div>
          <ChartLegendContent payload={keys.map((k) => ({ dataKey: k, value: k, color: 'x' })) as never} />
          <ChartTooltipContent
            active
            payload={keys.map((k) => ({ dataKey: k, name: k, value: 5, payload: {}, color: 'x' })) as never}
          />
        </div>
      </ChartContainer>,
    );
    // Once in the legend, once per tooltip row (the first also headlines the tooltip).
    for (const label of labels) expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/current0_30|days31_60/)).toBeNull();
  });

  it('formatCents is whole dollars from cents', () => {
    expect(formatCents(225000)).toBe('$2,250');
    expect(formatCents(0)).toBe('$0');
  });
});
