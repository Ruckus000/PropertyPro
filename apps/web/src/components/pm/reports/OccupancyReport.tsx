'use client';

import { useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, LabelList } from 'recharts';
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
  toOccupancySeriesRows,
} from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { lastPointLabel } from './last-point-label';
import { usePmReport, type OccupancyReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface OccupancyReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

export function OccupancyReport({ filters, enabled }: OccupancyReportProps) {
  const { data, isLoading, isError, refetch } = usePmReport<OccupancyReportData>(
    'occupancy',
    filters,
    { enabled },
  );

  const chartConfig = useMemo(
    () => buildOccupancyChartConfig(data?.communityNames ?? []),
    [data?.communityNames],
  );
  const seriesRows = useMemo(
    () => toOccupancySeriesRows(data?.chartData ?? [], data?.communityNames ?? []),
    [data?.chartData, data?.communityNames],
  );

  const communityNames = data?.communityNames ?? [];
  const tableData = data?.tableData ?? [];
  const label = lastPointLabel(seriesRows.length, (v) => `${v}%`);

  const csvRows = tableData.map((r) => ({
    Community: r.communityName,
    'Total Units': r.totalUnits,
    Occupied: r.occupied,
    Vacant: r.vacant,
    'Rate (%)': r.rate,
    'Expiring Leases': r.expiringLeases,
  }));

  return (
    <ReportFrame
      isLoading={isLoading}
      failed={isError || !data}
      onRetry={() => refetch()}
      figureLabels={['Occupancy Rate', 'Vacant Units', 'Expiring Leases']}
      figures={() => {
        const { kpis } = data!;
        return [
          { label: kpis.currentOccupancy.label, value: `${kpis.currentOccupancy.value}%` },
          { label: kpis.vacantUnits.label, value: kpis.vacantUnits.value },
          { label: kpis.expiringLeases.label, value: kpis.expiringLeases.value },
        ];
      }}
      chartTitle="Occupancy Trends"
      chart={
        seriesRows.length > 0 ? (
          <ChartContainer config={chartConfig} aria-label="Multi-series line chart showing occupancy trends per community over time">
            <LineChart data={seriesRows} margin={{ top: 16, right: 24 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" />
              <YAxis domain={[0, 100]} unit="%" />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              {communityNames.map((_name, i) => (
                <Line
                  key={occupancySeriesKey(i)}
                  type="monotone"
                  dataKey={occupancySeriesKey(i)}
                  stroke={`var(--color-${occupancySeriesKey(i)})`}
                  strokeWidth={2}
                  dot={false}
                >
                  <LabelList dataKey={occupancySeriesKey(i)} content={label} />
                </Line>
              ))}
            </LineChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Community Occupancy Details"
      csv={{
        headers: ['Community', 'Total Units', 'Occupied', 'Vacant', 'Rate (%)', 'Expiring Leases'],
        rows: csvRows,
        filename: 'occupancy-report',
      }}
      table={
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
              <TableRow key={row.communityId}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${row.totalUnits} units · ${row.expiringLeases} expiring`}
                  />
                </TableCell>
                <TableCell className="text-right">{row.occupied}</TableCell>
                <TableCell className="text-right">{row.vacant}</TableCell>
                <TableCell className="text-right">{row.rate}%</TableCell>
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
      }
    />
  );
}
