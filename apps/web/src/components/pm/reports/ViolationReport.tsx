'use client';

import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from '@/components/ui/chart';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { violationChartConfig } from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { usePmReport, type ViolationReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface ViolationReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function ViolationReport({ filters, enabled }: ViolationReportProps) {
  const { data, isLoading, isError, refetch } = usePmReport<ViolationReportData>(
    'violations',
    filters,
    { enabled },
  );

  const chartData = data?.chartData ?? [];
  const tableData = data?.tableData ?? [];

  const csvRows = tableData.map((r) => ({
    Community: r.communityName,
    Total: r.total,
    Open: r.open,
    Fined: r.fined,
    Resolved: r.resolved,
    'Total Fines': formatCurrency(r.totalFines),
  }));

  return (
    <ReportFrame
      isLoading={isLoading}
      failed={isError || !data}
      onRetry={() => refetch()}
      figureLabels={['Total Violations', 'Open Violations', 'Total Fines']}
      figures={() => {
        const { kpis } = data!;
        return [
          { label: kpis.totalViolations.label, value: kpis.totalViolations.value },
          { label: kpis.openViolations.label, value: kpis.openViolations.value },
          { label: kpis.totalFines.label, value: formatCurrency(Number(kpis.totalFines.value)) },
        ];
      }}
      chartTitle="Violations by Community"
      chart={
        chartData.length > 0 ? (
          <ChartContainer config={violationChartConfig} aria-label="Horizontal bar chart showing violation breakdown per community">
            <BarChart data={chartData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" />
              <YAxis dataKey="communityName" type="category" width={150} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="open" fill="var(--color-open)" radius={[0, 4, 4, 0]} />
              <Bar dataKey="fined" fill="var(--color-fined)" radius={[0, 4, 4, 0]} />
              <Bar dataKey="resolved" fill="var(--color-resolved)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Community Violation Details"
      csv={{
        headers: ['Community', 'Total', 'Open', 'Fined', 'Resolved', 'Total Fines'],
        rows: csvRows,
        filename: 'violation-report',
      }}
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="text-right">Fined</TableHead>
              <TableHead className="text-right">Fines</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityId}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${row.total} total · ${row.resolved} resolved`}
                  />
                </TableCell>
                <TableCell className="text-right">{row.open}</TableCell>
                <TableCell className="text-right">{row.fined}</TableCell>
                <TableCell className="text-right">{formatCurrency(row.totalFines)}</TableCell>
              </TableRow>
            ))}
            {tableData.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center text-content-secondary">
                  No violation data available.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      }
    />
  );
}
