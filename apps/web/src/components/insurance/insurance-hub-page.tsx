/**
 * The insurance hub on the page kit: header, then the master-policy and
 * wind-mitigation sections (each owns its disclaimer, its add action and its
 * loading / error / empty states). The route does the auth, tenant exclusion
 * and feature gate before rendering this.
 */
import { Umbrella } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { InsuranceSummarySection } from '@/components/insurance/insurance-summary-section';
import { WindMitigationSection } from '@/components/insurance/wind-mitigation-section';
import type { OwnUnitOption } from './types';

interface InsuranceHubPageProps {
  communityId: number;
  communityName: string;
  canManage: boolean;
  /** The member's own units — the only ones a certificate request may name. */
  ownUnits: readonly OwnUnitOption[];
}

export function InsuranceHubPage({ communityId, communityName, canManage, ownUnits }: InsuranceHubPageProps) {
  return (
    <PageLayout
      template="list"
      records="cards"
      header={
        <PageHeader
          title="Insurance"
          icon={<Umbrella />}
          description="Your association's master-policy summary and wind-mitigation reports. These are records for your reference — the insurer's policy and agent-issued documents control, and nothing here says whether coverage is adequate."
        />
      }
    >
      <div className="flex flex-col gap-8">
        <InsuranceSummarySection communityId={communityId} canManage={canManage} ownUnits={ownUnits} />
        <WindMitigationSection communityId={communityId} communityName={communityName} canManage={canManage} />
      </div>
    </PageLayout>
  );
}
