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

// The server sends no status, only counts. A community is Compliant only with
// nothing overdue and nothing missing; below 80 it is At risk (the server's own
// line, `getComplianceStatusReport`'s atRiskCount); anything else (a good score
// with an overdue or missing posting) Needs attention. The glyph says which.
const AT_RISK_BELOW = 80;

function statusFor(row: { score: number; overdue: number; missing: number }): {
  label: string;
  kind: StatusGlyphKind;
} {
  if (row.missing === 0 && row.overdue === 0) return { label: 'Compliant', kind: 'done' };
  if (row.score < AT_RISK_BELOW) return { label: 'At risk', kind: 'overdue' };
  return { label: 'Needs attention', kind: 'attention' };
}

export function ComplianceReport({ filters, enabled }: ComplianceReportProps) {
  const { data, isLoading, isError, isPlaceholderData, refetch } = usePmReport<ComplianceReportData>(
    'compliance',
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
      figureLabels={reportFigureLabels('compliance')}
      notApplicable={({ kpis }) =>
        kpis === null
          ? {
              title: 'No condominiums or HOAs in this report',
              description:
                'The compliance report scores condominiums and HOAs against their statutory posting checklist. None of the communities in this report is a condominium or an HOA, so there is nothing to score.',
            }
          : null
      }
      figures={({ kpis }) =>
        kpis
          ? [
              { label: kpis.portfolioScore.label, value: `${kpis.portfolioScore.value}%` },
              { label: kpis.atRisk.label, value: kpis.atRisk.value },
              { label: kpis.overdueDocuments.label, value: kpis.overdueDocuments.value },
            ]
          : []
      }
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
          Status: statusFor(r).label,
        })),
        filename: 'compliance-report',
      })}
      table={({ tableData }) => (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Community</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Overdue</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Missing</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableData.map((row) => {
              const status = statusFor(row);
              return (
                <TableRow key={row.communityName}>
                  <TableCell>
                    <CommunityCell name={row.communityName} detail={`${row.satisfied} satisfied`}
                      phoneDetail={`${row.overdue} overdue · ${row.missing} missing`}
                    />
                  </TableCell>
                  <TableCell className="text-right">{row.score}%</TableCell>
                  <TableCell className="hidden text-right sm:table-cell">{row.overdue}</TableCell>
                  <TableCell className="hidden text-right sm:table-cell">{row.missing}</TableCell>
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
