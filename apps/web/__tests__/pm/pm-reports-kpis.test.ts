/**
 * The hook turns the server's RAW kpis (plain numbers under server key names)
 * into the labelled ReportKpi objects the components read. The report-client
 * test feeds the components already-transformed kpis, so this is the only place
 * the renaming (totalOutstandingCents -> totalOutstanding, ...) is pinned.
 */
import { describe, expect, it } from 'vitest';
import { reportFigureLabels, transformKpis } from '@/hooks/use-pm-reports';

describe('transformKpis', () => {
  it('delinquency: renames totalOutstandingCents and labels each figure', () => {
    const out = transformKpis('delinquency', { totalOutstandingCents: 225000, delinquentUnits: 6, avgDaysOverdue: 37 });
    expect(out).toEqual({
      totalOutstanding: { label: 'Total Outstanding', value: 225000 },
      delinquentUnits: { label: 'Delinquent Units', value: 6 },
      avgDaysOverdue: { label: 'Avg Days Overdue', value: 37 },
    });
  });

  it('maintenance: avgResolutionDays becomes avgResolution', () => {
    const out = transformKpis('maintenance', { totalRequests: 9, avgResolutionDays: 5, openRequests: 7 });
    expect(Object.keys(out)).toEqual(['totalRequests', 'avgResolution', 'openRequests']);
    expect(out.avgResolution).toEqual({ label: 'Avg Resolution', value: 5 });
  });

  it('compliance: atRiskCount becomes atRisk', () => {
    const out = transformKpis('compliance', { portfolioScore: 51, atRiskCount: 1, overdueDocuments: 0 });
    // One word per state: the table's status and the CSV say "At risk" too.
    expect(out.atRisk).toEqual({ label: 'At risk', value: 1 });
    expect(out.overdueDocuments).toEqual({ label: 'Overdue Documents', value: 0 });
  });

  it('the loading labels are the same names the band shows, in band order', () => {
    expect(reportFigureLabels('delinquency')).toEqual(['Total Outstanding', 'Delinquent Units', 'Avg Days Overdue']);
    expect(reportFigureLabels('compliance')).toEqual(['Portfolio Score', 'At risk', 'Overdue Documents']);
  });
});
