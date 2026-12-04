/**
 * The streamed body of the apartment dashboard: awaits the metrics, the
 * signatures read and the website card, then lays them out. A throw here (the
 * metrics read) goes to the page's error boundary, which sits inside the page
 * frame so the header stays.
 */
import { Section } from '@propertypro/ui/components/shared/section';
import type { loadApartmentMetrics } from '@/lib/queries/apartment-metrics';
import type { loadWebsiteLiveCard } from '@/lib/dashboard/load-website-live-card';
import { OnboardingChecklist } from '@/components/onboarding/onboarding-checklist';
import type { CelebrationNextStep } from '@/lib/onboarding/celebration-next-step';
import { WebsiteLiveCard } from '@/components/website-home/website-live-card';
import { ApartmentDashboard } from './apartment-dashboard';
import type { EsignPendingItem } from './dashboard-esign-pending';

interface ApartmentDashboardPanelsProps {
  metricsPromise: ReturnType<typeof loadApartmentMetrics>;
  /** `null` when the read failed. */
  pendingPromise: Promise<EsignPendingItem[] | null>;
  websiteCardPromise: ReturnType<typeof loadWebsiteLiveCard>;
  communityId: number;
  userId: string;
  celebrationNextStep: CelebrationNextStep | null;
  canWriteAnnouncements: boolean;
  canManageResidents: boolean;
}

export async function ApartmentDashboardPanels({
  metricsPromise,
  pendingPromise,
  websiteCardPromise,
  communityId,
  userId,
  celebrationNextStep,
  canWriteAnnouncements,
  canManageResidents,
}: ApartmentDashboardPanelsProps) {
  const [metrics, pendingSigners, websiteCard] = await Promise.all([
    metricsPromise,
    pendingPromise,
    websiteCardPromise,
  ]);

  return (
    <div className="flex flex-col gap-5">
      <ApartmentDashboard
        metrics={metrics}
        communityId={communityId}
        canWriteAnnouncements={canWriteAnnouncements}
        canManageResidents={canManageResidents}
        pendingSigners={pendingSigners}
      />
      {/* Both cards render nothing once done, dismissed or still loading, so each
          wrapper collapses (empty:hidden) and leaves no gap. */}
      <Section bare className="empty:hidden">
        {websiteCard ? (
          <WebsiteLiveCard
            communityId={communityId}
            communityName={metrics.communityName}
            publicUrl={websiteCard.publicUrl}
          />
        ) : null}
      </Section>
      <Section bare className="empty:hidden">
        <OnboardingChecklist
          communityId={communityId}
          communityName={metrics.communityName}
          userId={userId}
          nextStep={celebrationNextStep}
          variant={websiteCard ? 'secondary' : 'primary'}
        />
      </Section>
    </div>
  );
}
