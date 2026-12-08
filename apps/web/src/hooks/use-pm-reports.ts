'use client';

import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { requestJson } from '@/lib/api/request-json';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ReportType =
  | 'maintenance'
  | 'compliance'
  | 'occupancy'
  | 'violations'
  | 'delinquency';

export interface ReportFilters {
  dateFrom?: string;
  dateTo?: string;
  communityIds?: number[];
}

export interface ReportKpi {
  label: string;
  value: number | string;
  delta?: number;
  trend?: 'up' | 'down' | 'neutral';
}

// These row shapes mirror the server's report types
// (`packages/db/src/queries/pm-portfolio.ts`, "Report Query Types") field for
// field. Every money field is in CENTS. No row carries a community id: a
// community is identified by its name within one portfolio.

// --- Maintenance ---
export interface MaintenanceChartPoint {
  month: string;
  open: number;
  inProgress: number;
  resolved: number;
  total: number;
}

export interface MaintenanceTableRow {
  communityName: string;
  totalRequests: number;
  open: number;
  avgResolutionDays: number;
  longestOpenDays: number;
}

export interface MaintenanceReportData {
  kpis: { totalRequests: ReportKpi; avgResolution: ReportKpi; openRequests: ReportKpi };
  chartData: MaintenanceChartPoint[];
  tableData: MaintenanceTableRow[];
}

// --- Compliance ---
export interface ComplianceRow {
  communityName: string;
  communityType: string;
  score: number;
  satisfied: number;
  overdue: number;
  missing: number;
}

export interface ComplianceReportData {
  /** `null`: the report covers no condominium or HOA community, so it does not apply. */
  kpis: { portfolioScore: ReportKpi; atRisk: ReportKpi; overdueDocuments: ReportKpi } | null;
  chartData: ComplianceRow[];
  tableData: ComplianceRow[];
}

// --- Occupancy ---
/** One community in one month: the server sends the series long, not pivoted. */
export interface OccupancyChartPoint {
  month: string;
  communityName: string;
  occupancyRate: number;
}

export interface OccupancyTableRow {
  communityName: string;
  totalUnits: number;
  occupied: number;
  vacant: number;
  occupancyRate: number;
  expiring60d: number;
}

export interface OccupancyReportData {
  /** `null`: the report covers no apartment community, so it does not apply. */
  kpis: { currentOccupancy: ReportKpi; vacantUnits: ReportKpi; expiringLeases: ReportKpi } | null;
  chartData: OccupancyChartPoint[];
  tableData: OccupancyTableRow[];
}

// --- Violations ---
/** By category, not by community. */
export interface ViolationChartPoint {
  category: string;
  open: number;
  resolved: number;
  total: number;
}

export interface ViolationTableRow {
  communityName: string;
  totalViolations: number;
  open: number;
  fined: number;
  resolved: number;
  totalFinesCents: number;
}

export interface ViolationReportData {
  /** `totalFines` is in cents. */
  kpis: { totalViolations: ReportKpi; openViolations: ReportKpi; totalFines: ReportKpi };
  chartData: ViolationChartPoint[];
  tableData: ViolationTableRow[];
}

// --- Delinquency (cents) ---
export interface DelinquencyChartPoint {
  communityName: string;
  current0_30: number;
  days31_60: number;
  days61_90: number;
  days90Plus: number;
  total: number;
}

export interface DelinquencyTableRow extends DelinquencyChartPoint {
  unitsDelinquent: number;
}

export interface DelinquencyReportData {
  /** `totalOutstanding` is in cents. */
  kpis: {
    totalOutstanding: ReportKpi;
    delinquentUnits: ReportKpi;
    avgDaysOverdue: ReportKpi;
  };
  chartData: DelinquencyChartPoint[];
  tableData: DelinquencyTableRow[];
}

export type ReportData =
  | MaintenanceReportData
  | ComplianceReportData
  | OccupancyReportData
  | ViolationReportData
  | DelinquencyReportData;

// ---------------------------------------------------------------------------
// Query key factory
// ---------------------------------------------------------------------------

export const PM_REPORT_KEYS = {
  all: ['pm', 'report'] as const,
  report: (reportType: ReportType, filters: ReportFilters) =>
    ['pm', 'report', reportType, filters] as const,
};

const PM_REPORT_STALE_TIME = 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Fetcher
// ---------------------------------------------------------------------------

// Maps raw API kpis (plain numbers) to ReportKpi objects
function toKpi(label: string, value: unknown): ReportKpi {
  if (typeof value === 'object' && value !== null && 'label' in value) {
    return value as ReportKpi; // already transformed
  }
  return { label, value: value as number | string };
}

// Maintenance KPI labels
export const MAINTENANCE_KPI_MAP: Record<string, string> = {
  totalRequests: 'Total Requests',
  avgResolutionDays: 'Avg Resolution',
  openRequests: 'Open Requests',
};
export const COMPLIANCE_KPI_MAP: Record<string, string> = {
  portfolioScore: 'Portfolio Score',
  // The same word the table's status and the CSV use for a score below 80.
  atRiskCount: 'At risk',
  overdueDocuments: 'Overdue Documents',
};
export const OCCUPANCY_KPI_MAP: Record<string, string> = {
  currentOccupancy: 'Occupancy Rate',
  vacantUnits: 'Vacant Units',
  expiringLeases: 'Expiring Leases',
};
export const VIOLATION_KPI_MAP: Record<string, string> = {
  totalViolations: 'Total Violations',
  openViolations: 'Open Violations',
  totalFines: 'Total Fines',
};
export const DELINQUENCY_KPI_MAP: Record<string, string> = {
  totalOutstandingCents: 'Total Outstanding',
  delinquentUnits: 'Delinquent Units',
  avgDaysOverdue: 'Avg Days Overdue',
};

const KPI_MAP_BY_TYPE: Record<string, Record<string, string>> = {
  maintenance: MAINTENANCE_KPI_MAP,
  compliance: COMPLIANCE_KPI_MAP,
  occupancy: OCCUPANCY_KPI_MAP,
  violations: VIOLATION_KPI_MAP,
  delinquency: DELINQUENCY_KPI_MAP,
};

// Remap raw KPI keys to the typed format expected by components
const KPI_RENAME: Record<string, Record<string, string>> = {
  maintenance: { avgResolutionDays: 'avgResolution' },
  compliance: { atRiskCount: 'atRisk' },
  delinquency: { totalOutstandingCents: 'totalOutstanding' },
};

/** The three figure names for a report, in the order its band draws them. */
export function reportFigureLabels(reportType: ReportType): [string, string, string] {
  return Object.values(KPI_MAP_BY_TYPE[reportType] ?? {}) as [string, string, string];
}

export function transformKpis(reportType: ReportType, rawKpis: Record<string, unknown>): Record<string, ReportKpi> {
  const labelMap = KPI_MAP_BY_TYPE[reportType] ?? {};
  const renameMap = KPI_RENAME[reportType] ?? {};
  const result: Record<string, ReportKpi> = {};
  for (const [key, value] of Object.entries(rawKpis)) {
    const outKey = renameMap[key] ?? key;
    result[outKey] = toKpi(labelMap[key] ?? key, value);
  }
  return result;
}

async function fetchPmReport<T extends ReportData>(
  reportType: ReportType,
  filters: ReportFilters,
): Promise<T> {
  const params = new URLSearchParams();

  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.communityIds?.length) {
    params.set('communityIds', filters.communityIds.join(','));
  }

  const qs = params.toString();
  const url = `/api/v1/pm/reports/${reportType}${qs ? `?${qs}` : ''}`;

  const raw = await requestJson<Record<string, unknown>>(url);

  // Transform raw KPIs into ReportKpi objects. A `null` kpis (a report that
  // does not apply) passes through as `null`.
  if (raw.kpis && typeof raw.kpis === 'object') {
    raw.kpis = transformKpis(reportType, raw.kpis as Record<string, unknown>);
  }

  return raw as T;
}

export function getPmReportQueryOptions<T extends ReportData = ReportData>(
  reportType: ReportType,
  filters: ReportFilters = {},
) {
  return queryOptions({
    // Keep showing the previous page while a filter/page change refetches.
    placeholderData: keepPreviousData,
    queryKey: PM_REPORT_KEYS.report(reportType, filters),
    queryFn: () => fetchPmReport<T>(reportType, filters),
    staleTime: PM_REPORT_STALE_TIME,
  });
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function usePmReport<T extends ReportData = ReportData>(
  reportType: ReportType,
  filters: ReportFilters = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...getPmReportQueryOptions<T>(reportType, filters),
    enabled: options?.enabled ?? true,
  });
}
