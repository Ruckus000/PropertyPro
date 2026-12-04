/**
 * Apartment operational dashboard page — P2-36
 *
 * Only renders for apartment community types.
 * Non-apartment communities are redirected to the generic dashboard.
 *
 * [AGENTS #34] Always gates via CommunityFeatures, never via direct community_type check.
 */
import { Suspense } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { LayoutDashboard } from 'lucide-react';
import {
  getEffectiveFeatures,
  getFeaturesForCommunity,
  resolvePlanId,
} from '@propertypro/shared';
import { getSupportScope } from '@/lib/support/support-scope';
import { listMyPendingForActor } from '@/lib/services/esign-service';
import { logFailure } from '@/lib/services/esign/log';
import type { EsignPendingItem } from '@/components/dashboard/dashboard-esign-pending';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { checkPermissionV2 } from '@/lib/db/access-control';
import { loadApartmentMetrics } from '@/lib/queries/apartment-metrics';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { celebrationNextStepFor } from '@/lib/onboarding/celebration-next-step';
import { loadWebsiteLiveCard } from '@/lib/dashboard/load-website-live-card';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ApartmentDashboardPanels } from '@/components/dashboard/apartment-dashboard-panels';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';

/**
 * Requests waiting on the viewer, for the card. A failed read returns null, so
 * the dashboard says "Couldn't load signatures" instead of hiding the section or
 * drawing it as "nobody is waiting", and the rest of the page still renders.
 */
async function loadPendingSigners(
  communityId: number,
  userId: string,
  support: boolean,
): Promise<EsignPendingItem[] | null> {
  try {
    const rows = await listMyPendingForActor(communityId, userId, { support });
    return rows.map((r) => ({
      signerId: r.signerId,
      title: r.title,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      submissionExternalId: r.submissionExternalId,
      slug: r.slug,
      canSign: r.canSign,
      waitingFor: r.waitingFor,
    }));
  } catch (error) {
    logFailure('apartment dashboard: could not read requests waiting on the viewer', error);
    return null;
  }
}

interface ApartmentDashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ApartmentDashboardPage({
  searchParams,
}: ApartmentDashboardPageProps) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (!context.communityId) {
    redirect('/dashboard');
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);

  // Feature gate: redirect non-apartment communities [AGENTS #34]
  const features = getFeaturesForCommunity(membership.communityType);
  if (!features.hasLeaseTracking) {
    redirect('/dashboard');
  }

  const canWriteAnnouncements = checkPermissionV2(
    membership.role,
    membership.communityType,
    'announcements',
    'write',
    {
      isUnitOwner: membership.isUnitOwner,
    },
  );

  const canManageResidents = checkPermissionV2(
    membership.role,
    membership.communityType,
    'residents',
    'write',
    { isUnitOwner: membership.isUnitOwner },
  );

  const celebrationNextStep = celebrationNextStepFor({
    communityId: context.communityId,
    role: membership.role,
    communityType: membership.communityType,
    isUnitOwner: membership.isUnitOwner,
  });

  // Started (not awaited) so the metrics resolve inside the Suspense
  // boundary — the route shell flushes immediately and panels stream in.
  const metricsPromise = loadApartmentMetrics(context.communityId, userId, membership);
  // The plan decides, not the community type: a plan without e-sign shows no card.
  const effective = getEffectiveFeatures(
    membership.communityType,
    resolvePlanId(membership.subscriptionPlan),
  );
  const pendingPromise: Promise<EsignPendingItem[] | null> = effective.hasEsign
    ? loadPendingSigners(context.communityId, userId, getSupportScope(requestHeaders) !== null)
    : Promise.resolve([]);
  // Null unless a manager's website setup is not done (D18); resolves with the page.
  const websiteCardPromise = loadWebsiteLiveCard(context.communityId, membership.role, features);

  return (
    <PageLayout template="canvas" header={<PageHeader title="Dashboard" icon={<LayoutDashboard />} />}>
      {/* Inside the frame, so a failed read keeps the header and says so below it. */}
      <ErrorBoundary>
        <Suspense fallback={<ApartmentDashboardSkeleton />}>
          <ApartmentDashboardPanels
            metricsPromise={metricsPromise}
            pendingPromise={pendingPromise}
            websiteCardPromise={websiteCardPromise}
            communityId={context.communityId}
            userId={userId}
            celebrationNextStep={celebrationNextStep}
            canWriteAnnouncements={canWriteAnnouncements}
            canManageResidents={canManageResidents}
          />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

function ApartmentDashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-label="Loading dashboard">
      <Skeleton className="h-16 w-full rounded-md" />
      <div className="grid gap-5 cq-lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-md" />
        <Skeleton className="h-64 w-full rounded-md" />
      </div>
    </div>
  );
}
