/**
 * The Portfolio reports page, driven through the real `PmReportsClient` and the
 * real report components with the data hook mocked.
 *
 * Covers: the open report living in `?report=` (read, coerced, written with
 * replaceState and the other params kept), a failed read drawing an error and
 * never a band of zeros, a loaded report showing its three figures, every
 * table staying within five columns, and a report over no community of its
 * kind (`kpis: null`) saying so in words rather than drawing a figure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Result = { data?: unknown; isLoading?: boolean; isError?: boolean; isPlaceholderData?: boolean; refetch?: () => void };

const h = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  refetch: vi.fn(),
  results: {} as Record<string, unknown>,
  saved: vi.fn(),
}));

vi.mock('@/lib/utils/save-csv-file', () => ({ saveCsvFile: (...a: unknown[]) => h.saved(...a) }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => h.params,
  useRouter: () => ({ push: h.push, replace: h.replace }),
  usePathname: () => '/pm/reports',
}));

vi.mock('@/hooks/use-pm-reports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-pm-reports')>()),
  getPmReportQueryOptions: (type: string, filters: unknown) => ({
    queryKey: ['pm', 'report', type, filters],
    queryFn: async () => null,
  }),
  usePmReport: (type: string) => {
    const r = (h.results[type] ?? { isLoading: true }) as Result;
    return { data: r.data, isLoading: !!r.isLoading, isError: !!r.isError, isPlaceholderData: !!r.isPlaceholderData, refetch: r.refetch ?? h.refetch };
  },
}));

import { pivotOccupancyRows } from '@/components/pm/reports/chart-configs';
import { endLabels, lastPointLabel, spreadLabelYs } from '@/components/pm/reports/last-point-label';
import { PmReportsClient } from '@/components/pm/reports/PmReportsClient';

const kpi = (label: string, value: number | string) => ({ label, value });

// Rows and chart data are shaped EXACTLY like the server's report types
// (packages/db pm-portfolio.ts); `kpis` here are the already-transformed
// ReportKpi objects the hook hands the components (the raw server kpis are
// covered in pm-reports-kpis.test.ts). No communityId on any row, money in cents, occupancy chart rows long, the
// violations chart by category. Rows are the real sandbox rows.
const REPORTS = {
  maintenance: {
    kpis: {
      totalRequests: kpi('Total Requests', 9),
      avgResolution: kpi('Avg Resolution', 5),
      openRequests: kpi('Open Requests', 7),
    },
    chartData: [
      { month: '2026-11', open: 2, inProgress: 1, resolved: 4, total: 7 },
      { month: '2026-12', open: 3, inProgress: 2, resolved: 5, total: 10 },
    ],
    tableData: [
      { communityName: 'Sunset Ridge Apartments', totalRequests: 9, open: 7, avgResolutionDays: 5, longestOpenDays: 5 },
    ],
  },
  compliance: {
    kpis: {
      portfolioScore: kpi('Portfolio Score', 51),
      atRisk: kpi('At risk', 1),
      overdueDocuments: kpi('Overdue Documents', 0),
    },
    chartData: [
      { communityName: 'Sunset Condos', communityType: 'condo_718', score: 51, satisfied: 8, overdue: 1, missing: 3 },
    ],
    tableData: [
      { communityName: 'Sunset Condos', communityType: 'condo_718', score: 51, satisfied: 8, overdue: 1, missing: 3 },
      { communityName: 'Palm Shores', communityType: 'hoa_720', score: 85, satisfied: 17, overdue: 2, missing: 3 },
      { communityName: 'Bay Club', communityType: 'condo_718', score: 100, satisfied: 20, overdue: 0, missing: 0 },
    ],
  },
  occupancy: {
    kpis: {
      currentOccupancy: kpi('Occupancy Rate', 94),
      vacantUnits: kpi('Vacant Units', 26),
      expiringLeases: kpi('Expiring Leases', 4),
    },
    chartData: [
      { month: '2026-11', communityName: 'Sunset Ridge Apartments', occupancyRate: 0 },
      { month: '2026-12', communityName: 'Sunset Ridge Apartments', occupancyRate: 0 },
    ],
    tableData: [
      { communityName: 'Sunset Ridge Apartments', totalUnits: 26, occupied: 0, vacant: 26, occupancyRate: 0, expiring60d: 0 },
    ],
  },
  violations: {
    kpis: {
      totalViolations: kpi('Total Violations', 8),
      openViolations: kpi('Open Violations', 8),
      totalFines: kpi('Total Fines', 225000),
    },
    chartData: [{ category: 'noise', open: 2, resolved: 0, total: 2 }],
    tableData: [
      { communityName: 'Sunset Condos', totalViolations: 4, open: 4, fined: 1, resolved: 0, totalFinesCents: 225000 },
    ],
  },
  delinquency: {
    kpis: {
      totalOutstanding: kpi('Total Outstanding', 225000),
      delinquentUnits: kpi('Delinquent Units', 6),
      avgDaysOverdue: kpi('Avg Days Overdue', 37),
    },
    chartData: [
      { communityName: 'Sunset Condos', current0_30: 0, days31_60: 225000, days61_90: 0, days90Plus: 0, total: 225000 },
    ],
    tableData: [
      {
        communityName: 'Sunset Condos', current0_30: 0, days31_60: 225000, days61_90: 0,
        days90Plus: 0, total: 225000, unitsDelinquent: 6,
      },
    ],
  },
};

const LABELS: Record<keyof typeof REPORTS, string[]> = {
  maintenance: ['Total Requests', 'Avg Resolution', 'Open Requests'],
  compliance: ['Portfolio Score', 'At risk', 'Overdue Documents'],
  occupancy: ['Occupancy Rate', 'Vacant Units', 'Expiring Leases'],
  violations: ['Total Violations', 'Open Violations', 'Total Fines'],
  delinquency: ['Total Outstanding', 'Delinquent Units', 'Avg Days Overdue'],
};

const TABLE_TEXT: Record<keyof typeof REPORTS, string[]> = {
  maintenance: ['Sunset Ridge Apartments', '9', '7', '5d'],
  compliance: ['Sunset Condos', '8 satisfied', '51%', 'At risk', 'Needs attention', 'Compliant'],
  occupancy: ['26 units', '26', '0%'],
  violations: ['4 total', '0 resolved', '$2,250'],
  delinquency: ['$0 at 0-30d', '6 units', '$2,250'],
};
const BAND_TEXT: Record<keyof typeof REPORTS, string[]> = {
  maintenance: ['9', '5d', '7'],
  compliance: ['51%', '1', '0'],
  occupancy: ['94%', '26', '4'],
  violations: ['8', '$2,250'],
  delinquency: ['$2,250', '6', '37d'],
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

  it('every tab controls a tabpanel it labels, and the open report sits in its own', async () => {
    h.params = new URLSearchParams('report=occupancy');
    renderClient();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel, `no panel for the "${tab.textContent}" tab`).not.toBeNull();
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    }
    const title = await screen.findByText('Occupancy Trends');
    expect(screen.getByRole('tabpanel', { name: 'Occupancy' })).toContainElement(title);
  });
});

describe('chart data shaped as the server sends it', () => {
  it('pivots long occupancy rows into one series per community', () => {
    const { communityNames, rows } = pivotOccupancyRows([
      { month: '2026-12', communityName: 'B', occupancyRate: 80 },
      { month: '2026-11', communityName: 'A', occupancyRate: 70 },
      { month: '2026-11', communityName: 'B', occupancyRate: 75 },
      { month: '2026-12', communityName: 'A', occupancyRate: 72 },
    ]);
    expect(communityNames).toEqual(['B', 'A']);
    expect(rows).toEqual([
      { month: '2026-11', A: 70, B: 75 },
      { month: '2026-12', A: 72, B: 80 },
    ]);
  });

  it('lastPointLabel writes only at the last index', () => {
    const Label = lastPointLabel(3, (i) => `total ${i}`);
    expect(Label({ x: 1, y: 2, index: 0 })).toBeNull();
    expect(Label({ x: 1, y: 2, index: 1 })).toBeNull();
    expect(Label({ x: 1, y: 2 })).toBeNull();
    const { container } = render(<svg>{Label({ x: 1, y: 20, index: 2 })}</svg>);
    expect(container.querySelector('text')?.textContent).toBe('total 2');
  });

  it('spreadLabelYs keeps far labels put and parts near ones, in input order', () => {
    expect(spreadLabelYs([100, 10], 14)).toEqual([100, 10]);
    const out = spreadLabelYs([52, 50, 120], 14);
    expect(out[2]).toBe(120);
    expect(Math.abs(out[0]! - out[1]!)).toBeGreaterThanOrEqual(14);
    expect(out[1]).toBe(50); // the upper one stays; the lower one yields
  });

  it('spreadLabelYs pulls a run back up rather than past the plot bottom', () => {
    const out = spreadLabelYs([190, 192, 194], 14, 200);
    expect(Math.max(...out)).toBeLessThanOrEqual(200);
    const sorted = [...out].sort((a, b) => a - b);
    expect(sorted[1]! - sorted[0]!).toBeGreaterThanOrEqual(14);
    expect(sorted[2]! - sorted[1]!).toBeGreaterThanOrEqual(14);
  });
});

describe('endLabels (occupancy end-of-line labels)', () => {
  const xAxisMap = { 0: { scale: Object.assign((_v: unknown) => 100, { bandwidth: () => 20 }) } };
  const yAxisMap = { 0: { scale: (v: unknown) => 200 - Number(v) } };
  const offset = { top: 10, height: 200 };
  const series = [
    { key: 'community-0', month: '2026-12', value: 94 },
    { key: 'community-1', month: '2026-12', value: 93 },
  ];

  it('writes one label per series, in its colour, right of the point, apart and inside the plot', () => {
    const EndLabels = endLabels(series, (v) => `${v}%`);
    const { container } = render(<svg>{EndLabels({ xAxisMap, yAxisMap, offset })}</svg>);
    const texts = [...container.querySelectorAll('text')];
    expect(texts).toHaveLength(2);
    expect(texts.map((t) => t.style.fill)).toEqual(['var(--color-community-0)', 'var(--color-community-1)']);
    expect(texts.map((t) => t.textContent)).toEqual(['94%', '93%']);
    for (const t of texts) {
      expect(t.getAttribute('text-anchor')).toBe('start');
      expect(Number(t.getAttribute('x'))).toBeGreaterThan(110); // 100 + bandwidth/2, plus a gap
      expect(Number(t.getAttribute('y'))).toBeLessThanOrEqual(10 + 200);
    }
    const [a, b] = texts.map((t) => Number(t.getAttribute('y')));
    expect(Math.abs(a! - b!)).toBeGreaterThanOrEqual(14);
  });

  it('draws nothing without axis maps', () => {
    const EndLabels = endLabels(series, (v) => `${v}%`);
    expect(EndLabels({})).toBeNull();
  });

  it('sizes its text on the rem scale', () => {
    const EndLabels = endLabels(series, String);
    const { container } = render(<svg>{EndLabels({ xAxisMap, yAxisMap, offset })}</svg>);
    expect(container.querySelector('text')!.getAttribute('font-size')).toBe('0.75rem');
    const Last = lastPointLabel(1, () => 'x');
    const last = render(<svg>{Last({ x: 1, y: 20, index: 0 })}</svg>);
    expect(last.container.querySelector('text')!.getAttribute('font-size')).toBe('0.75rem');
  });
});

describe('CSV money keeps its cents', () => {
  for (const type of ['delinquency', 'violations'] as const) {
    it(`${type}: 123456 cents exports $1,234.56 while the screen shows whole dollars`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      const data = structuredClone(REPORTS[type]) as typeof REPORTS.delinquency & typeof REPORTS.violations;
      if (type === 'delinquency') {
        data.tableData[0]!.days31_60 = 123456;
        data.tableData[0]!.total = 123456;
      } else {
        data.tableData[0]!.totalFinesCents = 123456;
      }
      h.results[type] = { data };
      h.saved.mockClear();
      renderClient();
      const table = await screen.findByRole('table');
      expect(table.textContent).toContain('$1,235');
      await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
      expect(String(h.saved.mock.calls[0]![0])).toContain('$1,234.56');
    });
  }
});

describe('each report', () => {
  for (const type of Object.keys(REPORTS) as Array<keyof typeof REPORTS>) {
    it(`${type}: a loaded report shows its three figures and at most five columns`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      renderClient();
      // The loading skeleton wears the same figure names, so wait for the loaded table first.
      await screen.findByRole('table');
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

    it(`${type}: draws real numbers, never undefined, NaN or a bare percent`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      renderClient();
      const table = await screen.findByRole('table');
      const text = table.textContent ?? '';
      expect(text).not.toMatch(/undefined|NaN/);
      expect(text).not.toMatch(/(^|\D)%/);
      for (const expected of TABLE_TEXT[type]) expect(text).toContain(expected);
      const band = screen.getAllByRole('definition').map((d) => d.textContent).join(' ');
      expect(band).not.toMatch(/undefined|NaN/);
      for (const expected of BAND_TEXT[type]) expect(band).toContain(expected);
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

  it('a refresh that fails after a good read keeps the figures under a warning', async () => {
    h.results.maintenance = { data: REPORTS.maintenance, isError: true };
    renderClient();
    expect(await screen.findByText(/We couldn.t refresh this report/)).toBeInTheDocument();
    expect(screen.queryByText(/We couldn.t load this report/)).not.toBeInTheDocument();
    // The last good read stays on screen.
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('definition').map((d) => d.textContent).join(' ')).toContain('9');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('while new filters load, the previous figures are marked as previous', async () => {
    h.results.maintenance = { data: REPORTS.maintenance, isPlaceholderData: true };
    renderClient();
    await screen.findByRole('table');
    expect(screen.getByText(/The figures below are from the previous ones/)).toBeInTheDocument();
    expect(screen.getByRole('table').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('a settled read carries no previous-filters note', async () => {
    renderClient();
    await screen.findByRole('table');
    expect(screen.queryByText(/previous ones/)).not.toBeInTheDocument();
    expect(screen.getByRole('table').closest('[aria-busy="true"]')).toBeNull();
  });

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
    // One row per state: a good score with an overdue posting is not "Compliant".
    const rowFor = (name: string) => within(within(table).getByText(name).closest('tr')!);
    expect(rowFor('Sunset Condos').getByText('At risk')).toBeInTheDocument();
    expect(rowFor('Palm Shores').getByText('Needs attention')).toBeInTheDocument();
    expect(rowFor('Palm Shores').queryByText('Compliant')).toBeNull();
    expect(rowFor('Bay Club').getByText('Compliant')).toBeInTheDocument();
    expect(table.querySelectorAll('svg')).toHaveLength(3);
  });

  it('below sm the answer columns stay and the hidden numbers fold under the name', async () => {
    const hidden: Record<string, { headers: string[]; phone: string[] }> = {
      maintenance: { headers: ['Total', 'Avg Resolution'], phone: ['9 total', '5d avg resolution'] },
      compliance: { headers: ['Overdue', 'Missing'], phone: ['1 overdue', '3 missing'] },
      delinquency: { headers: ['31-60d', '61-90d', '90+d'], phone: ['31-60d $2,250', '61-90d $0', '90+d $0'] },
    };
    for (const [type, spec] of Object.entries(hidden)) {
      cleanup();
      h.params = new URLSearchParams(`report=${type}`);
      renderClient();
      const table = await screen.findByRole('table');
      for (const name of spec.headers) {
        const th = within(table).getByRole('columnheader', { name });
        expect(th.className).toContain('hidden');
        expect(th.className).toContain('sm:table-cell');
      }
      // The answer columns are never hidden.
      const shown = within(table).getAllByRole('columnheader').filter((th) => !th.className.includes('hidden'));
      expect(shown.length).toBeGreaterThanOrEqual(2);
      const phoneLine = table.querySelector('tbody tr .sm\\:hidden')!;
      expect(phoneLine).not.toBeNull();
      for (const text of spec.phone) expect(phoneLine.textContent).toContain(text);
    }
  });

  it('occupancy claims no expiring count the server cannot give, in the row or the CSV', async () => {
    h.params = new URLSearchParams('report=occupancy');
    renderClient();
    const table = await screen.findByRole('table');
    expect(table.textContent).not.toMatch(/expiring/i);
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(h.saved).toHaveBeenCalledTimes(1);
    const [csv] = h.saved.mock.calls[0]!;
    const [header, row] = String(csv).split('\r\n');
    expect(header).toContain('Expiring Leases');
    expect(row!.endsWith(',')).toBe(true); // the last cell is empty, not 0
  });

  const NOT_APPLICABLE = {
    compliance: { title: 'No condominiums or HOAs in this report', words: /None of the communities in this report is a condominium or an HOA/ },
    occupancy: { title: 'No apartments in this report', words: /None of the communities in this report is an apartment community/ },
  } as const;
  for (const type of Object.keys(NOT_APPLICABLE) as Array<keyof typeof NOT_APPLICABLE>) {
    it(`${type}: a report over no community of its kind says so, and draws no figure, chart, table or CSV`, async () => {
      h.params = new URLSearchParams(`report=${type}`);
      // Exactly what the server sends (pm-portfolio.ts) after the hook passes the null kpis through.
      h.results[type] = { data: { kpis: null, chartData: [], tableData: [] } };
      renderClient();
      expect(await screen.findByRole('heading', { name: NOT_APPLICABLE[type].title })).toBeInTheDocument();
      expect(screen.getByText(NOT_APPLICABLE[type].words)).toBeInTheDocument();
      // No band: neither a figure name nor a value, and above all no 0%.
      expect(screen.queryAllByRole('definition')).toHaveLength(0);
      for (const label of LABELS[type]) expect(screen.queryByText(label)).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/(^|\D)0%/);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
      // Not an error, and the page around it stays.
      expect(screen.queryByText(/We couldn.t/)).not.toBeInTheDocument();
      expect(screen.getByRole('tablist', { name: 'Report' })).toBeInTheDocument();
    });
  }

  it('occupancy with no chart rows says so plainly, with no filter advice', async () => {
    h.params = new URLSearchParams('report=occupancy');
    h.results.occupancy = { data: { ...REPORTS.occupancy, chartData: [] } };
    renderClient();
    expect(await screen.findByText(/Occupancy over time isn.t recorded yet/)).toBeInTheDocument();
    expect(screen.queryByText(/adjusting your date range/i)).toBeNull();
    expect(screen.queryByText('No data for the selected period')).toBeNull();
  });
});
