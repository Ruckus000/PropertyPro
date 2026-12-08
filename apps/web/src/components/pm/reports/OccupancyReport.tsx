'use client';

import { useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Customized } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from '@/components/ui/chart';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  buildOccupancyChartConfig,
  occupancySeriesKey,
  pivotOccupancyRows,
  toOccupancySeriesRows,
} from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { endLabels } from './last-point-label';
import { reportFigureLabels, usePmReport, type OccupancyReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface OccupancyReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

export function OccupancyReport({ filters, enabled }: OccupancyReportProps) {
  const { data, isLoading, isError, isPlaceholderData, refetch } = usePmReport<OccupancyReportData>(
    'occupancy',
    filters,
    { enabled },
  );

  // The server sends one row per community per month; the chart wants a row per
  // month with a column per community.
  const chart = useMemo(() => {
    const { communityNames, rows } = pivotOccupancyRows(data?.chartData ?? []);
    const seriesRows = toOccupancySeriesRows(rows, communityNames);
    const last = seriesRows[seriesRows.length - 1];
    const ends = last
      ? communityNames.flatMap((_n, i) => {
          const value = last[occupancySeriesKey(i)];
          return typeof value === 'number'
            ? [{ key: occupancySeriesKey(i), month: String(last.month), value }]
            : [];
        })
      : [];
    return {
      communityNames,
      seriesRows,
      config: buildOccupancyChartConfig(communityNames),
      EndLabels: endLabels(ends, (v) => `${v}%`),
    };
  }, [data?.chartData]);

  return (
    <ReportFrame
      isLoading={isLoading}
      data={data}
      isError={isError}
      isPlaceholderData={isPlaceholderData}
      onRetry={() => refetch()}
      figureLabels={reportFigureLabels('occupancy')}
      notApplicable={({ kpis }) =>
        kpis === null
          ? {
              title: 'No apartments in this report',
              description:
                'The occupancy report counts leased and vacant units in apartment communities. None of the communities in this report is an apartment community, so there is nothing to count.',
            }
          : null
      }
      figures={({ kpis }) =>
        kpis
          ? [
              { label: kpis.currentOccupancy.label, value: `${kpis.currentOccupancy.value}%` },
              { label: kpis.vacantUnits.label, value: kpis.vacantUnits.value },
              { label: kpis.expiringLeases.label, value: kpis.expiringLeases.value },
            ]
          : []
      }
      chartTitle="Occupancy Trends"
      emptyChart={
        <p className="text-sm text-content-secondary">
          Occupancy over time isn&apos;t recorded yet. The figures above are as of today.
        </p>
      }
      chart={() =>
        chart.seriesRows.length > 0 ? (
          <ChartContainer config={chart.config} aria-label="Multi-series line chart showing occupancy trends per community over time">
            {/* The right margin is the room for each line's end label. */}
            <LineChart data={chart.seriesRows} margin={{ top: 16, right: 48 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" />
              <YAxis domain={[0, 100]} unit="%" />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              {chart.communityNames.map((_name, i) => (
                <Line
                  key={occupancySeriesKey(i)}
                  type="monotone"
                  dataKey={occupancySeriesKey(i)}
                  stroke={`var(--color-${occupancySeriesKey(i)})`}
                  strokeWidth={2}
                  dot={false}
                />
              ))}
              <Customized component={chart.EndLabels} />
            </LineChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Community Occupancy Details"
      csv={({ tableData }) => ({
        headers: ['Community', 'Total Units', 'Occupied', 'Vacant', 'Rate (%)', 'Expiring Leases'],
        rows: tableData.map((r) => ({
          Community: r.communityName,
          'Total Units': r.totalUnits,
          Occupied: r.occupied,
          Vacant: r.vacant,
          'Rate (%)': r.occupancyRate,
          // The server cannot count expiring leases yet and sends a fixed 0; a
          // zero in a file someone imports would be read as a count. Left empty.
          'Expiring Leases': '',
        })),
        filename: 'occupancy-report',
      })}
      table={({ tableData }) => (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">Occupied</TableHead>
              <TableHead className="text-right">Vacant</TableHead>
              <TableHead className="text-right">Rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityName}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${row.totalUnits} units`}
                  />
                </TableCell>
                <TableCell className="text-right">{row.occupied}</TableCell>
                <TableCell className="text-right">{row.vacant}</TableCell>
                <TableCell className="text-right">{row.occupancyRate}%</TableCell>
              </TableRow>
            ))}
            {tableData.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center text-content-secondary">
                  No occupancy data available.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    />
  );
}
