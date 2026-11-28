// breadcrumbs:exempt — delegated to apps/web/src/components/violations/ArcNewRequestPage.tsx
// page-template: delegated to apps/web/src/components/violations/ArcNewRequestPage.tsx
/**
 * Submit an ARC application. Residents only.
 *
 * Mirrors `/violations/report`, the sibling resident-submit flow, including its
 * handling of a resident with no unit association: the form needs a unit the
 * submitter actually holds, and `createArcSubmissionForCommunity` rejects any
 * other, so a resident with none is told plainly rather than shown a form that
 * cannot succeed.
 *
 * Reviewers are sent back to the queue instead of seeing this form. Submitting
 * on a resident's behalf is not a thing the API supports — `requireArcSubmitterRole`
 * demands `role === 'resident'` — so offering the form to a manager would only
 * produce a 403 after they had filled it in.
 */
import { redirect } from 'next/navigation';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { getFeaturesForCommunity } from '@propertypro/shared';
import { createScopedClient } from '@propertypro/db';
import { getActorUnitIds, isResidentRole } from '@/lib/violations/common';
import { FeatureGate } from '@/components/billing/feature-gate';
import { ArcNewRequestPage } from '@/components/violations/ArcNewRequestPage';
import { withUnitLabels } from '@/lib/units/unit-labels';

interface PageProps {
  searchParams: Promise<SearchParams>;
}

export default async function NewArcRequestPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const rawId = Number(params['communityId']);

  if (!Number.isInteger(rawId) || rawId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }

  const communityId = rawId;
  let userId: string;

  try {
    userId = await requireAuthenticatedUserId();
  } catch {
    redirect('/auth/login');
  }

  const membership = await requireCommunityMembership(communityId, userId);

  const typeFeatures = getFeaturesForCommunity(membership.communityType);
  if (!typeFeatures.hasARC) {
    redirect('/dashboard?reason=feature-unavailable');
  }

  if (!isResidentRole(membership.role)) {
    redirect(`/arc-requests?communityId=${communityId}`);
  }

  const scoped = createScopedClient(communityId);
  const unitIds = await getActorUnitIds(scoped, userId);
  const units = (await withUnitLabels(scoped, unitIds.map((unitId) => ({ unitId })))).map((u) => ({
    id: u.unitId,
    label: u.unitLabel,
  }));

  return (
    <FeatureGate feature="hasARC" communityId={communityId}>
      <ArcNewRequestPage
        communityId={communityId}
        units={units}
        defaultUnitId={unitIds.length === 1 ? (unitIds[0] as number) : null}
      />
    </FeatureGate>
  );
}
