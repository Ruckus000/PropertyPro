import type { ChartConfig } from '@/components/ui/chart';

// ---------------------------------------------------------------------------
// Maintenance — stacked area
// ---------------------------------------------------------------------------

export const maintenanceChartConfig: ChartConfig = {
  open: {
    label: 'Open',
    color: 'hsl(0, 84%, 60%)',       // red-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  inProgress: {
    label: 'In Progress',
    color: 'hsl(38, 92%, 50%)',      // amber-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  resolved: {
    label: 'Resolved',
    color: 'hsl(142, 71%, 45%)',     // green-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
};

// ---------------------------------------------------------------------------
// Compliance — grouped bar
// ---------------------------------------------------------------------------

export const complianceChartConfig: ChartConfig = {
  satisfied: {
    label: 'Satisfied',
    color: 'hsl(142, 71%, 45%)',     // green-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  overdue: {
    label: 'Overdue',
    color: 'hsl(38, 92%, 50%)',      // amber-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  missing: {
    label: 'Missing',
    color: 'hsl(0, 84%, 60%)',       // red-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
};

// ---------------------------------------------------------------------------
// Occupancy — multi-series line (colors assigned dynamically)
// ---------------------------------------------------------------------------

const OCCUPANCY_COLORS = [
  'hsl(221, 83%, 53%)',  // blue-600  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  'hsl(262, 83%, 58%)',  // violet-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  'hsl(142, 71%, 45%)',  // green-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  'hsl(38, 92%, 50%)',   // amber-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  'hsl(0, 84%, 60%)',    // red-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  'hsl(199, 89%, 48%)',  // sky-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
];

/**
 * The chart key for the i-th community series. Never the community name: the
 * config's keys are written verbatim into a <style> block by ChartStyle, and a
 * name is user-supplied text. The payload names its series by name only (no
 * ids), so the key is the series' position in `communityNames`.
 */
export function occupancySeriesKey(index: number): string {
  return `community-${index}`;
}

export function buildOccupancyChartConfig(communityNames: string[]): ChartConfig {
  const config: ChartConfig = {};
  communityNames.forEach((name, i) => {
    config[occupancySeriesKey(i)] = {
      label: name,
      color: OCCUPANCY_COLORS[i % OCCUPANCY_COLORS.length]!,
    };
  });
  return config;
}

/**
 * The server sends occupancy long — one `{month, communityName, occupancyRate}`
 * row per community per month. A line chart wants one row per month with a
 * column per community, so pivot here. Series order is first appearance; months
 * are ISO `YYYY-MM` strings, so a plain sort is chronological.
 */
export function pivotOccupancyRows(
  rows: ReadonlyArray<{ month: string; communityName: string; occupancyRate: number }>,
): { communityNames: string[]; rows: Array<{ month: string; [communityName: string]: string | number }> } {
  const communityNames: string[] = [];
  const byMonth = new Map<string, { month: string; [communityName: string]: string | number }>();
  for (const r of rows) {
    if (!communityNames.includes(r.communityName)) communityNames.push(r.communityName);
    const row = byMonth.get(r.month) ?? { month: r.month };
    row[r.communityName] = r.occupancyRate;
    byMonth.set(r.month, row);
  }
  return {
    communityNames,
    rows: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/** Re-key name-keyed chart rows by `occupancySeriesKey`, to match the config. */
export function toOccupancySeriesRows(
  chartData: ReadonlyArray<{ month: string; [communityName: string]: string | number }>,
  communityNames: string[],
): Array<Record<string, string | number>> {
  return chartData.map((row) => {
    const out: Record<string, string | number> = { month: row.month };
    communityNames.forEach((name, i) => {
      const value = row[name];
      if (value !== undefined) out[occupancySeriesKey(i)] = value;
    });
    return out;
  });
}

// ---------------------------------------------------------------------------
// Violations — horizontal stacked bar, by category
// ---------------------------------------------------------------------------

export const violationChartConfig: ChartConfig = {
  open: {
    label: 'Open',
    color: 'hsl(0, 84%, 60%)',       // red-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  resolved: {
    label: 'Resolved',
    color: 'hsl(142, 71%, 45%)',     // green-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
};

// ---------------------------------------------------------------------------
// Delinquency — stacked horizontal bar (aging buckets)
// ---------------------------------------------------------------------------

// Keyed by the server's field names, because the legend and tooltip find a series
// by its dataKey. The Bars take their fill from this config directly rather than
// `var(--color-<key>)`: guard:token-coverage's var regex stops at `_`, so
// `--color-current0_30` would read as the undefined `--color-current0`.
export const delinquencyChartConfig: ChartConfig = {
  current0_30: {
    label: '0-30 days',
    color: 'hsl(142, 71%, 45%)',     // green-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  days31_60: {
    label: '31-60 days',
    color: 'hsl(48, 96%, 53%)',      // yellow-400  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  days61_90: {
    label: '61-90 days',
    color: 'hsl(25, 95%, 53%)',      // orange-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
  days90Plus: {
    label: '90+ days',
    color: 'hsl(0, 84%, 60%)',       // red-500  // design-tokens:exempt — recharts fill/stroke requires a literal color string per series; not a themeable UI surface
  },
};
