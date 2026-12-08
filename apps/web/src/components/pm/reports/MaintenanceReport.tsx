'use client';

import { useMemo } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, LabelList } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from '@/components/ui/chart';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { maintenanceChartConfig } from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { lastPointLabel } from './last-point-label';
import { reportFigureLabels, usePmReport, type MaintenanceReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface MaintenanceReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

export function MaintenanceReport({ filters, enabled }: MaintenanceReportProps) {
  const { data, isLoading, isError, isPlaceholderData, refetch } = usePmReport<MaintenanceReportData>(
    'maintenance',
    filters,
    { enabled },
  );

  // One label: the last month's total, above the top of the stack. The rows
  // carry it; a stacked series' own value is only its band.
  const chartRows = data?.chartData;
  const totalLabel = useMemo(
    () => lastPointLabel(chartRows?.length ?? 0, (i) => String(chartRows?.[i]?.total ?? '')),
    [chartRows],
  );

  return (
    <ReportFrame
      isLoading={isLoading}
      data={data}
      isError={isError}
      isPlaceholderData={isPlaceholderData}
      onRetry={() => refetch()}
      figureLabels={reportFigureLabels('maintenance')}
      figures={({ kpis }) => [
        { label: kpis.totalRequests.label, value: kpis.totalRequests.value },
        { label: kpis.avgResolution.label, value: `${kpis.avgResolution.value}d` },
        { label: kpis.openRequests.label, value: kpis.openRequests.value },
      ]}
      chartTitle="Maintenance Volume Over Time"
      chart={({ chartData }) =>
        chartData.length > 0 ? (
          <ChartContainer config={maintenanceChartConfig} aria-label="Stacked area chart showing maintenance request volumes over time">
            <AreaChart data={chartData} margin={{ top: 16, right: 24 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" />
              <YAxis />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Area
                type="monotone"
                dataKey="resolved"
                stackId="1"
                fill="var(--color-resolved)"
                stroke="var(--color-resolved)"
                fillOpacity={0.6}
              />
              <Area
                type="monotone"
                dataKey="inProgress"
                stackId="1"
                fill="var(--color-inProgress)"
                stroke="var(--color-inProgress)"
                fillOpacity={0.6}
              />
              <Area
                type="monotone"
                dataKey="open"
                stackId="1"
                fill="var(--color-open)"
                stroke="var(--color-open)"
                fillOpacity={0.6}
              >
                <LabelList dataKey="open" content={totalLabel} />
              </Area>
            </AreaChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="By Community"
      csv={({ tableData }) => ({
        headers: ['Community', 'Total', 'Open', 'Avg Resolution (days)', 'Longest Open (days)'],
        rows: tableData.map((r) => ({
          Community: r.communityName,
          Total: r.totalRequests,
          Open: r.open,
          'Avg Resolution (days)': r.avgResolutionDays,
          'Longest Open (days)': r.longestOpenDays,
        })),
        filename: 'maintenance-report',
      })}
      table={({ tableData }) => (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Total</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Avg Resolution</TableHead>
              <TableHead className="text-right">Longest Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityName}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    phoneDetail={`${row.totalRequests} total · ${row.avgResolutionDays}d avg resolution`}
                  />
                </TableCell>
                <TableCell className="hidden text-right sm:table-cell">{row.totalRequests}</TableCell>
                <TableCell className="text-right">{row.open}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{row.avgResolutionDays}d</TableCell>
                <TableCell className="text-right">{row.longestOpenDays}d</TableCell>
              </TableRow>
            ))}
            {tableData.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-content-secondary">
                  No maintenance data available.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    />
  );
}
