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
import { CommunityCell, ReportFrame, formatCents, formatCentsExact } from './ReportFrame';
import { reportFigureLabels, usePmReport, type DelinquencyReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface DelinquencyReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

export function DelinquencyReport({ filters, enabled }: DelinquencyReportProps) {
  const { data, isLoading, isError, isPlaceholderData, refetch } = usePmReport<DelinquencyReportData>(
    'delinquency',
    filters,
    { enabled },
  );

  return (
    <ReportFrame
      isLoading={isLoading}
      data={data}
      isError={isError}
      isPlaceholderData={isPlaceholderData}
      onRetry={() => refetch()}
      figureLabels={reportFigureLabels('delinquency')}
      figures={({ kpis }) => [
        { label: kpis.totalOutstanding.label, value: formatCents(Number(kpis.totalOutstanding.value)) },
        { label: kpis.delinquentUnits.label, value: kpis.delinquentUnits.value },
        { label: kpis.avgDaysOverdue.label, value: `${kpis.avgDaysOverdue.value}d` },
      ]}
      chartTitle="Delinquency Aging by Community"
      chart={({ chartData }) =>
        chartData.length > 0 ? (
          <ChartContainer config={delinquencyChartConfig} aria-label="Stacked horizontal bar chart showing delinquency aging buckets per community">
            <BarChart data={chartData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={(v: number) => formatCents(v)} />
              <YAxis dataKey="communityName" type="category" width={150} />
              <ChartTooltip content={<ChartTooltipContent valueFormatter={formatCents} />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="current0_30" stackId="aging" fill={delinquencyChartConfig.current0_30!.color} />
              <Bar dataKey="days31_60" stackId="aging" fill={delinquencyChartConfig.days31_60!.color} />
              <Bar dataKey="days61_90" stackId="aging" fill={delinquencyChartConfig.days61_90!.color} />
              <Bar dataKey="days90Plus" stackId="aging" fill={delinquencyChartConfig.days90Plus!.color} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Delinquency by Community"
      csv={({ tableData }) => ({
        headers: ['Community', '0-30 days', '31-60 days', '61-90 days', '90+ days', 'Total', 'Delinquent Units'],
        rows: tableData.map((r) => ({
          Community: r.communityName,
          '0-30 days': formatCentsExact(r.current0_30),
          '31-60 days': formatCentsExact(r.days31_60),
          '61-90 days': formatCentsExact(r.days61_90),
          '90+ days': formatCentsExact(r.days90Plus),
          Total: formatCentsExact(r.total),
          'Delinquent Units': r.unitsDelinquent,
        })),
        filename: 'delinquency-report',
      })}
      table={({ tableData }) => (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="hidden text-right sm:table-cell">31-60d</TableHead>
              <TableHead className="hidden text-right sm:table-cell">61-90d</TableHead>
              <TableHead className="hidden text-right sm:table-cell">90+d</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => (
              <TableRow key={row.communityName}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${formatCents(row.current0_30)} at 0-30d · ${row.unitsDelinquent} units`}
                    phoneDetail={`31-60d ${formatCents(row.days31_60)} · 61-90d ${formatCents(row.days61_90)} · 90+d ${formatCents(row.days90Plus)}`}
                  />
                </TableCell>
                <TableCell className="hidden text-right sm:table-cell">{formatCents(row.days31_60)}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{formatCents(row.days61_90)}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{formatCents(row.days90Plus)}</TableCell>
                <TableCell className="text-right font-medium">{formatCents(row.total)}</TableCell>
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
      )}
    />
  );
}
