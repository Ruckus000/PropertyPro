// breadcrumbs:exempt — delegated to apps/web/src/components/esign/submission-detail.tsx
// page-template: delegated to apps/web/src/components/esign/submission-detail.tsx
/**
 * E-Sign submission detail page.
 *
 * Route: /esign/submissions/[id]?communityId=X
 * Auth: admin roles only.
 * Feature gate: hasEsign must be true, except that a community whose plan lost
 * E-Sign but still has requests out reads them without it (see
 * `resolveEsignPlanAccess`). The detail page then offers only view, download,
 * finish and cancel.
 *
 * Two-column layout: PDF preview (left), status/signer cards/timeline (right).
 */
import { redirect } from 'next/navigation';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { isAdminRole, getFeaturesForCommunity } from '@propertypro/shared';
import { SubmissionDetail } from '@/components/esign/submission-detail';
import { FeatureGate } from '@/components/billing/feature-gate';
import { resolveEsignPlanAccess } from '@/lib/esign/plan-access';

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}

export default async function SubmissionDetailPage({
  params,
  searchParams,
}: PageProps) {
  const [resolvedParams, resolvedSearch] = await Promise.all([
    params,
    searchParams,
  ]);
  const rawId = Number(resolvedSearch['communityId']);
  const submissionId = Number(resolvedParams.id);

  if (!Number.isInteger(rawId) || rawId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }
  if (!Number.isInteger(submissionId) || submissionId <= 0) {
    redirect('/esign?reason=invalid-submission');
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
  if (!typeFeatures.hasEsign) {
    redirect('/dashboard?reason=feature-not-available');
  }

  if (!isAdminRole(membership.role)) {
    redirect('/dashboard?reason=insufficient-permissions');
  }

  if ((await resolveEsignPlanAccess(membership, communityId)) === 'read') {
    return <SubmissionDetail communityId={communityId} submissionId={submissionId} />;
  }

  return (
    <FeatureGate feature="hasEsign" communityId={communityId}>
      <SubmissionDetail
        communityId={communityId}
        submissionId={submissionId}
      />
    </FeatureGate>
  );
}
