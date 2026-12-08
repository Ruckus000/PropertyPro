'use client';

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
import { usePmReport, type MaintenanceReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface MaintenanceReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

export function MaintenanceReport({ filters, enabled }: MaintenanceReportProps) {
  const { data, isLoading, isError, refetch } = usePmReport<MaintenanceReportData>(
    'maintenance',
    filters,
    { enabled },
  );

  const chartData = data?.chartData ?? [];
  const tableData = data?.tableData ?? [];
  const label = lastPointLabel(chartData.length, String);

  const csvRows = tableData.map((r) => ({
    Community: r.communityName,
    Total: r.total,
    Open: r.open,
    'Avg Resolution (days)': r.avgResolutionDays,
    'Longest Open (days)': r.longestOpenDays,
  }));

  return (
    <ReportFrame
      isLoading={isLoading}
      failed={isError || !data}
      onRetry={() => refetch()}
      figureLabels={['Total Requests', 'Avg Resolution', 'Open Requests']}
      figures={() => {
        const { kpis } = data!;
        return [
          { label: kpis.totalRequests.label, value: kpis.totalRequests.value },
          { label: kpis.avgResolution.label, value: `${kpis.avgResolution.value}d` },
          { label: kpis.openRequests.label, value: kpis.openRequests.value },
        ];
      }}
      chartTitle="Maintenance Volume Over Time"
      chart={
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
              >
                <LabelList dataKey="resolved" content={label} />
              </Area>
              <Area
                type="monotone"
                dataKey="inProgress"
                stackId="1"
                fill="var(--color-inProgress)"
                stroke="var(--color-inProgress)"
                fillOpacity={0.6}
              >
                <LabelList dataKey="inProgress" content={label} />
              </Area>
              <Area
                type="monotone"
                dataKey="open"
                stackId="1"
                fill="var(--color-open)"
                stroke="var(--color-open)"
                fillOpacity={0.6}
              >
                <LabelList dataKey="open" content={label} />
              </Area>
            </AreaChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="By Community"
      csv={{
        headers: ['Community', 'Total', 'Open', 'Avg Resolution (days)', 'Longest Open (days)'],
        rows: csvRows,
        filename: 'maintenance-report',
      }}
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="text-right">Avg Resolution</TableHead>
              <TableHead className="text-right">Longest Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityId}>
                <TableCell><CommunityCell name={row.communityName} /></TableCell>
                <TableCell className="text-right">{row.total}</TableCell>
                <TableCell className="text-right">{row.open}</TableCell>
                <TableCell className="text-right">{row.avgResolutionDays}d</TableCell>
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
      }
    />
  );
}
