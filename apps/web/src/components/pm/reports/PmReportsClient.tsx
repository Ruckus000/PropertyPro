'use client';

import { useCallback, useMemo, type ComponentType } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PAGE_TAB, PAGE_TABS_LIST } from '@/components/shared/page-tabs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUrlView } from '@/hooks/use-url-view';
import { ReportFilters, parseReportFilters } from './ReportFilters';
import { ReportTabSkeleton } from './ReportTabSkeleton';
import { PageHeader } from '@/components/shared/page-header';
import { getPmReportQueryOptions, reportFigureLabels, type ReportFilters as ReportFilterValues, type ReportType } from '@/hooks/use-pm-reports';

interface Community {
  communityId: number;
  communityName: string;
}

interface PmReportsClientProps {
  communities: Community[];
}

interface ReportPanelProps {
  filters: ReportFilterValues;
  enabled: boolean;
}

const DEFAULT_REPORT_TAB: ReportType = 'maintenance';

const DESCRIPTION =
  'Maintenance, compliance, occupancy, violations and delinquency across the communities you manage.';

const loadMaintenanceReport = () =>
  import('./MaintenanceReport').then((module) => module.MaintenanceReport);
const loadComplianceReport = () =>
  import('./ComplianceReport').then((module) => module.ComplianceReport);
const loadOccupancyReport = () =>
  import('./OccupancyReport').then((module) => module.OccupancyReport);
const loadViolationReport = () =>
  import('./ViolationReport').then((module) => module.ViolationReport);
const loadDelinquencyReport = () =>
  import('./DelinquencyReport').then((module) => module.DelinquencyReport);

const REPORT_COMPONENT_PRELOADERS: Record<
  ReportType,
  () => Promise<ComponentType<ReportPanelProps>>
> = {
  maintenance: loadMaintenanceReport,
  compliance: loadComplianceReport,
  occupancy: loadOccupancyReport,
  violations: loadViolationReport,
  delinquency: loadDelinquencyReport,
};

const REPORT_COMPONENTS: Record<ReportType, ComponentType<ReportPanelProps>> = {
  maintenance: dynamic(loadMaintenanceReport, {
    loading: () => <ReportTabSkeleton figureLabels={reportFigureLabels('maintenance')} />,
  }),
  compliance: dynamic(loadComplianceReport, {
    loading: () => <ReportTabSkeleton figureLabels={reportFigureLabels('compliance')} />,
  }),
  occupancy: dynamic(loadOccupancyReport, {
    loading: () => <ReportTabSkeleton figureLabels={reportFigureLabels('occupancy')} />,
  }),
  violations: dynamic(loadViolationReport, {
    loading: () => <ReportTabSkeleton figureLabels={reportFigureLabels('violations')} />,
  }),
  delinquency: dynamic(loadDelinquencyReport, {
    loading: () => <ReportTabSkeleton figureLabels={reportFigureLabels('delinquency')} />,
  }),
};

const TABS: { value: ReportType; label: string }[] = [
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'occupancy', label: 'Occupancy' },
  { value: 'violations', label: 'Violations' },
  { value: 'delinquency', label: 'Delinquency' },
];

/** Anything unknown is Maintenance — the report the route has always opened on. */
function coerceReport(value: string | null): ReportType {
  return TABS.some((tab) => tab.value === value) ? (value as ReportType) : DEFAULT_REPORT_TAB;
}

export function PmReportsClient({ communities }: PmReportsClientProps) {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { view: activeTab, setView } = useUrlView('report', coerceReport);

  const filters = useMemo(
    () => parseReportFilters(searchParams),
    [searchParams],
  );

  const handleTabChange = useCallback((value: string) => {
    const nextTab = coerceReport(value);
    if (nextTab === activeTab) {
      return;
    }

    void REPORT_COMPONENT_PRELOADERS[nextTab]();
    void queryClient.prefetchQuery(getPmReportQueryOptions(nextTab, filters));

    setView(nextTab);
  }, [activeTab, filters, queryClient, setView]);

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange}>
      <PageLayout
        template="canvas"
        header={<PageHeader title="Reports" description={DESCRIPTION} />}
        tabs={
          <TabsList aria-label="Report" className={PAGE_TABS_LIST}>
            {TABS.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value} className={PAGE_TAB}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        }
      >
        <div className="flex flex-col gap-5">
          <ReportFilters communities={communities} />
          {/* One panel per tab, so each trigger's aria-controls names a real
              element. Radix mounts, and so fetches, the selected report only. */}
          {TABS.map((tab) => {
            const Report = REPORT_COMPONENTS[tab.value];
            return (
              <TabsContent key={tab.value} value={tab.value} className="mt-0">
                <Report filters={filters} enabled />
              </TabsContent>
            );
          })}
        </div>
      </PageLayout>
    </Tabs>
  );
}
