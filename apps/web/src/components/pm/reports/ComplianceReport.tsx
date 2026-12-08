'use client';

import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from '@/components/ui/chart';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { complianceChartConfig } from './chart-configs';
import { CommunityCell, ReportFrame } from './ReportFrame';
import { reportFigureLabels, usePmReport, type ComplianceReportData, type ReportFilters } from '@/hooks/use-pm-reports';

interface ComplianceReportProps {
  filters: ReportFilters;
  enabled: boolean;
}

// The server sends no status, only a score, and counts a community "at risk"
// below 80 (`getComplianceStatusReport`'s atRiskCount) — so the table uses the
// same line. The words are the ones this table has always shown; the glyph says
// which state each is.
const AT_RISK_BELOW = 80;

function statusFor(score: number): { label: string; kind: StatusGlyphKind } {
  return score < AT_RISK_BELOW
    ? { label: 'At Risk', kind: 'attention' }
    : { label: 'Compliant', kind: 'done' };
}

export function ComplianceReport({ filters, enabled }: ComplianceReportProps) {
  const { data, isLoading, isError, refetch } = usePmReport<ComplianceReportData>(
    'compliance',
    filters,
    { enabled },
  );

  return (
    <ReportFrame
      isLoading={isLoading}
      data={data}
      isError={isError}
      onRetry={() => refetch()}
      figureLabels={reportFigureLabels('compliance')}
      figures={({ kpis }) => [
        { label: kpis.portfolioScore.label, value: `${kpis.portfolioScore.value}%` },
        { label: kpis.atRisk.label, value: kpis.atRisk.value },
        { label: kpis.overdueDocuments.label, value: kpis.overdueDocuments.value },
      ]}
      chartTitle="Compliance by Community"
      chart={({ chartData }) =>
        chartData.length > 0 ? (
          <ChartContainer config={complianceChartConfig} aria-label="Grouped bar chart showing compliance status per community">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="communityName" />
              <YAxis />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="satisfied" fill="var(--color-satisfied)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="overdue" fill="var(--color-overdue)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="missing" fill="var(--color-missing)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        ) : null
      }
      tableTitle="Community Compliance Details"
      csv={({ tableData }) => ({
        headers: ['Community', 'Score (%)', 'Satisfied', 'Overdue', 'Missing', 'Status'],
        rows: tableData.map((r) => ({
          Community: r.communityName,
          'Score (%)': r.score,
          Satisfied: r.satisfied,
          Overdue: r.overdue,
          Missing: r.missing,
          Status: statusFor(r.score).label,
        })),
        filename: 'compliance-report',
      })}
      table={({ tableData }) => (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead className="text-right">Overdue</TableHead>
              <TableHead className="text-right">Missing</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => {
              const status = statusFor(row.score);
              return (
                <TableRow key={row.communityName}>
                  <TableCell>
                    <CommunityCell name={row.communityName} detail={`${row.satisfied} satisfied`} />
                  </TableCell>
                  <TableCell className="text-right">{row.score}%</TableCell>
                  <TableCell className="text-right">{row.overdue}</TableCell>
                  <TableCell className="text-right">{row.missing}</TableCell>
                  <TableCell>
                    <StatusGlyph kind={status.kind} label={status.label} />
                  </TableCell>
                </TableRow>
              );
            })}
            {tableData.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-content-secondary">
                  No compliance data available.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    />
  );
}
