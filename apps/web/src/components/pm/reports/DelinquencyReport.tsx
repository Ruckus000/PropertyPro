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
import { delinquencyChartConfig } from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { usePmReport, type DelinquencyReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface DelinquencyReportProps {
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

export function DelinquencyReport({ filters, enabled }: DelinquencyReportProps) {
  const { data, isLoading, isError, refetch } = usePmReport<DelinquencyReportData>(
    'delinquency',
    filters,
    { enabled },
  );

  const chartData = data?.chartData ?? [];
  const tableData = data?.tableData ?? [];

  const csvRows = tableData.map((r) => ({
    Community: r.communityName,
    '0-30 days': formatCurrency(r.days0to30),
    '31-60 days': formatCurrency(r.days31to60),
    '61-90 days': formatCurrency(r.days61to90),
    '90+ days': formatCurrency(r.days90plus),
    Total: formatCurrency(r.total),
    'Delinquent Units': r.delinquentUnits,
  }));

  return (
    <ReportFrame
      isLoading={isLoading}
      failed={isError || !data}
      onRetry={() => refetch()}
      figureLabels={['Total Outstanding', 'Delinquent Units', 'Avg Days Overdue']}
      figures={() => {
        const { kpis } = data!;
        return [
          { label: kpis.totalOutstanding.label, value: formatCurrency(Number(kpis.totalOutstanding.value)) },
          { label: kpis.delinquentUnits.label, value: kpis.delinquentUnits.value },
          { label: kpis.avgDaysOverdue.label, value: `${kpis.avgDaysOverdue.value}d` },
        ];
      }}
      chartTitle="Delinquency Aging by Community"
      chart={
        chartData.length > 0 ? (
          <ChartContainer config={delinquencyChartConfig} aria-label="Stacked horizontal bar chart showing delinquency aging buckets per community">
            <BarChart data={chartData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={(v: number) => formatCurrency(v)} />
              <YAxis dataKey="communityName" type="category" width={150} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="days0to30" stackId="aging" fill="var(--color-days0to30)" />
              <Bar dataKey="days31to60" stackId="aging" fill="var(--color-days31to60)" />
              <Bar dataKey="days61to90" stackId="aging" fill="var(--color-days61to90)" />
              <Bar dataKey="days90plus" stackId="aging" fill="var(--color-days90plus)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Delinquency by Community"
      csv={{
        headers: ['Community', '0-30 days', '31-60 days', '61-90 days', '90+ days', 'Total', 'Delinquent Units'],
        rows: csvRows,
        filename: 'delinquency-report',
      }}
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">31-60d</TableHead>
              <TableHead className="text-right">61-90d</TableHead>
              <TableHead className="text-right">90+d</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityId}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${formatCurrency(row.days0to30)} at 0-30d · ${row.delinquentUnits} units`}
                  />
                </TableCell>
                <TableCell className="text-right">{formatCurrency(row.days31to60)}</TableCell>
                <TableCell className="text-right">{formatCurrency(row.days61to90)}</TableCell>
                <TableCell className="text-right">{formatCurrency(row.days90plus)}</TableCell>
                <TableCell className="text-right font-medium">{formatCurrency(row.total)}</TableCell>
              </TableRow>
            ))}
            {tableData.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-content-secondary">
                  No delinquency data available.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      }
    />
  );
}
