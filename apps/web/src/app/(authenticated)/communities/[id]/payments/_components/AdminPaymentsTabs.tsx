'use client';

import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import { CreditCard } from 'lucide-react';
import type { CommunityType } from '@propertypro/shared';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AssessmentManager } from '@/components/finance/assessment-manager';
import { DelinquencyTable } from '@/components/finance/delinquency-table';
import { FinanceKpiRow } from '@/components/finance/finance-kpi-row';
import { LedgerTable } from '@/components/finance/ledger-table';
import { RecentPayments } from '@/components/finance/recent-payments';
import { Skeleton } from '@/components/ui/skeleton';
import { needsRefund, useSurplusPayments } from '@/hooks/use-surplus-payments';

// Its dialogs and switch are dead weight on the four everyday views. Client
// only: Radix ids drift between server and client under next/dynamic.
const RefundsTab = dynamic(
  () => import('@/components/finance/refunds-tab').then((mod) => mod.RefundsTab),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true">
        <span className="sr-only">Loading refunds</span>
        <Skeleton className="h-32 w-full" />
      </div>
    ),
  },
);

/**
 * One switcher over four readings of one ledger.
 *
 * This used to be two levels: "Overview | Assessments" here, and
 * "Assessments | Delinquency | Ledger | Recent Payments" again inside
 * Overview — "Assessments" twice meaning the same thing, both levels reading
 * the same `?tab=` param, and the inner Assessments tab unmounting the whole
 * dashboard because the outer level claimed that value first. Flattened per
 * the design prototype (pp-money.js): Overview / Assessments / Delinquency /
 * Ledger, with recent payments on the overview. Refunds joined later: payments
 * that have to go back, and the rule that returns them.
 */
type AdminPaymentsTab = 'overview' | 'assessments' | 'delinquency' | 'ledger' | 'refunds';

// The same underline tabs the Community Board uses (components/board/board-chrome.tsx).
const TABS_LIST =
  'h-auto w-full justify-start gap-1 rounded-none border-b border-edge-strong bg-transparent p-0 text-content-tertiary';
const TAB_TRIGGER =
  'min-h-11 rounded-none border-b-2 border-transparent px-3 py-2 text-content-tertiary hover:text-content md:min-h-0 data-[state=active]:border-content data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-content data-[state=active]:shadow-none';

const TABS: ReadonlyArray<{ value: AdminPaymentsTab; label: string }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'assessments', label: 'Assessments' },
  { value: 'delinquency', label: 'Delinquency' },
  { value: 'ledger', label: 'Ledger' },
  { value: 'refunds', label: 'Refunds' },
];

/**
 * `payments` was the retired inner tab for recent payments, which now live on
 * the overview — old links keep landing somewhere sensible. Anything else
 * unknown is the overview too.
 */
function coercePaymentsTab(value: string | null): AdminPaymentsTab {
  switch (value) {
    case 'assessments':
    case 'delinquency':
    case 'ledger':
    case 'refunds':
      return value;
    default:
      return 'overview';
  }
}

interface AdminPaymentsTabsProps {
  communityId: number;
  communityType: CommunityType;
  userId: string;
  userRole: string;
  /** The community's IANA time zone; one-time charges are dated by it. */
  timeZone: string;
}

export function AdminPaymentsTabs({ communityId, communityType, userId, userRole, timeZone }: AdminPaymentsTabsProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTab = coercePaymentsTab(searchParams.get('tab'));
  // `?unitId=` narrows the ledger to one unit (the Directory's unit panel links here).
  const rawUnitId = Number(searchParams.get('unitId'));
  const unitId = Number.isInteger(rawUnitId) && rawUnitId > 0 ? rawUnitId : undefined;

  function showAllUnits() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('unitId');
    window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
  }

  function handleTabChange(nextValue: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', coercePaymentsTab(nextValue));
    // `replace`, not `push`: Back should leave the page, not walk every view.
    window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
  }

  // In-app notices can be turned off, so the tab itself says when money must go back.
  const { data: surplusPayments } = useSurplusPayments(communityId);
  const refundsDue = surplusPayments?.filter(needsRefund).length ?? 0;

  const tabs = (
    <TabsList aria-label="Payments view" className={TABS_LIST}>
      {TABS.map((tab) => (
        <TabsTrigger key={tab.value} value={tab.value} className={TAB_TRIGGER}>
          {tab.value === 'refunds' && refundsDue > 0 ? `Refunds (${refundsDue})` : tab.label}
        </TabsTrigger>
      ))}
    </TabsList>
  );

  // No `about` sentence: tenant exclusions and manager-only writes make
  // describeAccess overclaim here.
  return (
    <Tabs value={activeTab} onValueChange={handleTabChange}>
      <PageLayout
        template="list"
        header={
          <PageHeader
            title="Payments"
            icon={<CreditCard />}
            description="Assessments, what each unit owes, and the ledger behind it."
          />
        }
        tabs={tabs}
      >
        {/* Only the active panel mounts its body: a cold entry on Ledger fetches the
            ledger and nothing else. The others stay as empty hidden panels, so every
            tab has something to point at. The overview enables the delinquency KPIs
            outright — an overview that reads "--" for overdue is not an overview. */}
        <TabsContent value="overview" className="mt-0">
          <div className="space-y-5">
            <FinanceKpiRow communityId={communityId} delinquencyEnabled />
            <RecentPayments communityId={communityId} />
          </div>
        </TabsContent>
        <TabsContent value="assessments" className="mt-0">
          <AssessmentManager
            communityId={communityId}
            communityType={communityType}
            userId={userId}
            userRole={userRole}
            timeZone={timeZone}
          />
        </TabsContent>
        <TabsContent value="delinquency" className="mt-0">
          <DelinquencyTable communityId={communityId} />
        </TabsContent>
        <TabsContent value="ledger" className="mt-0">
          <LedgerTable communityId={communityId} unitId={unitId} onShowAllUnits={showAllUnits} />
        </TabsContent>
        <TabsContent value="refunds" className="mt-0">
          <RefundsTab communityId={communityId} userRole={userRole} timeZone={timeZone} />
        </TabsContent>
      </PageLayout>
    </Tabs>
  );
}
