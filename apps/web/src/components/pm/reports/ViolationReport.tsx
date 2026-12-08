'use client';

import { useMemo } from 'react';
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
import { CommunityCell, ReportFrame, formatCents, formatCentsExact } from './ReportFrame';
import { reportFigureLabels, usePmReport, type ViolationReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface ViolationReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

/** A stored category ("noise", "pet_policy") as words: spaces, first letter up. */
function categoryLabel(category: string): string {
  const words = category.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function ViolationReport({ filters, enabled }: ViolationReportProps) {
  const { data, isLoading, isError, isPlaceholderData, refetch } = usePmReport<ViolationReportData>(
    'violations',
    filters,
    { enabled },
  );

  const chartRows = useMemo(
    () => (data?.chartData ?? []).map((r) => ({ ...r, category: categoryLabel(r.category) })),
    [data?.chartData],
  );

  return (
    <ReportFrame
      isLoading={isLoading}
      data={data}
      isError={isError}
      isPlaceholderData={isPlaceholderData}
      onRetry={() => refetch()}
      figureLabels={reportFigureLabels('violations')}
      figures={({ kpis }) => [
        { label: kpis.totalViolations.label, value: kpis.totalViolations.value },
        { label: kpis.openViolations.label, value: kpis.openViolations.value },
        { label: kpis.totalFines.label, value: formatCents(Number(kpis.totalFines.value)) },
      ]}
      chartTitle="Violations by Category"
      chart={({ chartData }) =>
        chartData.length > 0 ? (
          <ChartContainer config={violationChartConfig} aria-label="Horizontal stacked bar chart showing open and resolved violations per category">
            <BarChart data={chartRows} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" allowDecimals={false} />
              <YAxis dataKey="category" type="category" width={110} interval={0} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="open" stackId="violations" fill="var(--color-open)" />
              <Bar dataKey="resolved" stackId="violations" fill="var(--color-resolved)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Community Violation Details"
      csv={({ tableData }) => ({
        headers: ['Community', 'Total', 'Open', 'Fined', 'Resolved', 'Total Fines'],
        rows: tableData.map((r) => ({
          Community: r.communityName,
          Total: r.totalViolations,
          Open: r.open,
          Fined: r.fined,
          Resolved: r.resolved,
          'Total Fines': formatCentsExact(r.totalFinesCents),
        })),
        filename: 'violation-report',
      })}
      table={({ tableData }) => (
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
              <TableRow key={row.communityName}>
                <TableCell>
                  <CommunityCell
                    name={row.communityName}
                    detail={`${row.totalViolations} total · ${row.resolved} resolved`}
                  />
                </TableCell>
                <TableCell className="text-right">{row.open}</TableCell>
                <TableCell className="text-right">{row.fined}</TableCell>
                <TableCell className="text-right">{formatCents(row.totalFinesCents)}</TableCell>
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
      )}
    />
  );
}
