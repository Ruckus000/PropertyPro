/**
 * The Portfolio reports page, driven through the real `PmReportsClient` and the
 * real report components with the data hook mocked.
 *
 * Covers: the open report living in `?report=` (read, coerced, written with
 * replaceState and the other params kept), a failed read drawing an error and
 * never a band of zeros, a loaded report showing its three figures, and every
 * table staying within five columns.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Result = { data?: unknown; isLoading?: boolean; isError?: boolean; refetch?: () => void };

const h = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  refetch: vi.fn(),
  results: {} as Record<string, unknown>,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => h.params,
  useRouter: () => ({ push: h.push, replace: h.replace }),
  usePathname: () => '/pm/reports',
}));

vi.mock('@/hooks/use-pm-reports', () => ({
  getPmReportQueryOptions: (type: string, filters: unknown) => ({
    queryKey: ['pm', 'report', type, filters],
    queryFn: async () => null,
  }),
  usePmReport: (type: string) => {
    const r = (h.results[type] ?? { isLoading: true }) as Result;
    return { data: r.data, isLoading: !!r.isLoading, isError: !!r.isError, refetch: r.refetch ?? h.refetch };
  },
}));

import { PmReportsClient } from '@/components/pm/reports/PmReportsClient';

const kpi = (label: string, value: number | string) => ({ label, value });

const REPORTS = {
  maintenance: {
    kpis: {
      totalRequests: kpi('Total Requests', 41),
      avgResolution: kpi('Avg Resolution', 3),
      openRequests: kpi('Open Requests', 7),
    },
    chartData: [
      { month: 'Jan', open: 2, inProgress: 1, resolved: 4 },
      { month: 'Feb', open: 3, inProgress: 2, resolved: 5 },
    ],
    tableData: [
      { communityId: 1, communityName: 'Alpha Towers', total: 20, open: 3, avgResolutionDays: 2, longestOpenDays: 9 },
    ],
  },
  compliance: {
    kpis: {
      portfolioScore: kpi('Portfolio Score', 88),
      atRisk: kpi('At Risk', 2),
      overdueDocuments: kpi('Overdue Documents', 5),
    },
    chartData: [{ communityName: 'Alpha Towers', satisfied: 8, overdue: 1, missing: 0 }],
    tableData: [
      { communityId: 1, communityName: 'Alpha Towers', score: 90, satisfied: 8, overdue: 1, missing: 0, status: 'at_risk' },
    ],
  },
  occupancy: {
    kpis: {
      currentOccupancy: kpi('Occupancy Rate', 94),
      vacantUnits: kpi('Vacant Units', 12),
      expiringLeases: kpi('Expiring Leases', 6),
    },
    chartData: [
      { month: 'Jan', 'Alpha Towers': 90 },
      { month: 'Feb', 'Alpha Towers': 94 },
    ],
    communityNames: ['Alpha Towers'],
    tableData: [
      { communityId: 1, communityName: 'Alpha Towers', totalUnits: 120, occupied: 113, vacant: 7, rate: 94, expiringLeases: 3 },
    ],
  },
  violations: {
    kpis: {
      totalViolations: kpi('Total Violations', 14),
      openViolations: kpi('Open Violations', 4),
      totalFines: kpi('Total Fines', 125000),
    },
    chartData: [{ communityName: 'Alpha Towers', open: 2, fined: 1, resolved: 5 }],
    tableData: [
      { communityId: 1, communityName: 'Alpha Towers', total: 8, open: 2, fined: 1, resolved: 5, totalFines: 50000 },
    ],
  },
  delinquency: {
    kpis: {
      totalOutstanding: kpi('Total Outstanding', 250000),
      delinquentUnits: kpi('Delinquent Units', 9),
      avgDaysOverdue: kpi('Avg Days Overdue', 41),
    },
    chartData: [{ communityName: 'Alpha Towers', days0to30: 100, days31to60: 50, days61to90: 20, days90plus: 10 }],
    tableData: [
      {
        communityId: 1, communityName: 'Alpha Towers', days0to30: 100, days31to60: 50,
        days61to90: 20, days90plus: 10, total: 180, delinquentUnits: 4,
      },
    ],
  },
};

const LABELS: Record<keyof typeof REPORTS, string[]> = {
  maintenance: ['Total Requests', 'Avg Resolution', 'Open Requests'],
  compliance: ['Portfolio Score', 'At Risk', 'Overdue Documents'],
  occupancy: ['Occupancy Rate', 'Vacant Units', 'Expiring Leases'],
  violations: ['Total Violations', 'Open Violations', 'Total Fines'],
  delinquency: ['Total Outstanding', 'Delinquent Units', 'Avg Days Overdue'],
};

function renderClient() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <PmReportsClient communities={[{ communityId: 1, communityName: 'Alpha Towers' }]} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // recharts' ResponsiveContainer needs it; jsdom has none.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  h.params = new URLSearchParams();
  h.results = { ...REPORTS };
  for (const key of Object.keys(REPORTS)) h.results[key] = { data: REPORTS[key as keyof typeof REPORTS] };
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  h.push.mockClear();
  h.refetch.mockClear();
});

describe('the open report is in the address', () => {
  it('?report=occupancy selects Occupancy and shows that report', async () => {
    h.params = new URLSearchParams('report=occupancy');
    renderClient();
    expect(screen.getByRole('tab', { name: 'Occupancy' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Occupancy Trends')).toBeInTheDocument();
    expect(screen.queryByText('Maintenance Volume Over Time')).not.toBeInTheDocument();
  });

  it('an unknown value opens Maintenance', async () => {
    h.params = new URLSearchParams('report=bogus');
    renderClient();
    expect(screen.getByRole('tab', { name: 'Maintenance' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Maintenance Volume Over Time')).toBeInTheDocument();
  });

  it('no value opens Maintenance', () => {
    renderClient();
    expect(screen.getByRole('tab', { name: 'Maintenance' })).toHaveAttribute('aria-selected', 'true');
  });

  it('clicking a tab writes ?report= with replaceState and keeps the other params', async () => {
    h.params = new URLSearchParams('communityIds=1,2');
    renderClient();
    await userEvent.click(screen.getByRole('tab', { name: 'Violations' }));
    // Radix activates on mousedown and again on focus; with the address mocked
    // the view never moves, so both land. Either way it is replaceState, never push.
    expect(window.history.replaceState).toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    const url = String(vi.mocked(window.history.replaceState).mock.calls[0]![2]);
    expect(url).toContain('/pm/reports?');
    expect(url).toContain('report=violations');
    expect(url).toContain('communityIds=1%2C2');
  });

  it('Apply keeps ?report= in the address it pushes', async () => {
    h.params = new URLSearchParams('report=compliance');
    renderClient();
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(String(h.push.mock.calls[0]![0])).toContain('report=compliance');
  });

  it('the tab row names itself "Report"', () => {
    renderClient();
    expect(screen.getByRole('tablist', { name: 'Report' })).toBeInTheDocument();
  });
});

describe('each report', () => {
  for (const type of Object.keys(REPORTS) as Array<keyof typeof REPORTS>) {
    it(`${type}: a loaded report shows its three figures and at most five columns`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      renderClient();
      for (const label of LABELS[type]) {
        // A column can share a figure's name ("Avg Resolution"), so look in the band.
        const term = (await screen.findAllByText(label)).find((el) => el.tagName === 'DT');
        expect(term).toBeDefined();
      }
      expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
      const headers = screen.getAllByRole('columnheader');
      expect(headers.length).toBeGreaterThan(1);
      expect(headers.length).toBeLessThanOrEqual(5);
    });

    it(`${type}: a failed read says so, draws no figures, and Try again refetches`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      h.results[type] = { isError: true };
      renderClient();
      expect(await screen.findByText(/We couldn.t load this report/)).toBeInTheDocument();
      for (const label of LABELS[type]) expect(screen.queryByText(label)).not.toBeInTheDocument();
      expect(screen.queryByText('0')).not.toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      // Header, tabs and filters stay.
      expect(screen.getByRole('tablist', { name: 'Report' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Report filters' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(h.refetch).toHaveBeenCalledTimes(1);
    });
  }

  it('loading draws no zero in the band', async () => {
    h.results.maintenance = { isLoading: true };
    renderClient();
    const band = (await screen.findByText('Total Requests')).closest('dl')!;
    expect(within(band).getAllByText('Loading')).toHaveLength(3);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('compliance status is a glyph with its word', async () => {
    h.params = new URLSearchParams('report=compliance');
    renderClient();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('At Risk')).toBeInTheDocument();
    expect(table.querySelector('svg')).not.toBeNull();
  });
});
