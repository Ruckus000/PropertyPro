// page-template: delegated to apps/web/src/components/esign/esign-page-shell.tsx
/**
 * E-Sign landing page.
 *
 * Route: /esign?communityId=X
 * Auth: admin roles only.
 * Feature gate: hasEsign must be true, except that a community whose plan lost
 * E-Sign but still has requests out reads them without it (see
 * `resolveEsignPlanAccess`).
 *
 * One screen, three URL-backed views: Requests / Waiting on / Templates.
 * Primary CTA follows the view.
 */
import { redirect } from 'next/navigation';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { requirePageAuthenticatedUser } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { getFeaturesForCommunity, isAdminRole } from '@propertypro/shared';
import { EsignPageShell } from '@/components/esign/esign-page-shell';
import { FeatureGate } from '@/components/billing/feature-gate';
import { resolveEsignPlanAccess } from '@/lib/esign/plan-access';
import { listStarterForms } from '@/lib/services/esign/starter-render';

interface PageProps {
  searchParams: Promise<SearchParams>;
}

export default async function EsignPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const rawId = Number(params['communityId']);

  if (!Number.isInteger(rawId) || rawId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }

  const communityId = rawId;
  // The full user, not just the id: the "Awaiting your signature" panel matches
  // the viewer against each signer by user id OR email.
  let viewer: { id: string; email: string | null };

  try {
    viewer = await requirePageAuthenticatedUser();
  } catch {
    redirect('/auth/login');
  }

  const membership = await requireCommunityMembership(communityId, viewer.id);

  // Type-gate first (community type doesn't support e-sign at all → redirect).
  // Plan-gate is delegated to <FeatureGate> for the marketing surface.
  const typeFeatures = getFeaturesForCommunity(membership.communityType);
  if (!typeFeatures.hasEsign) {
    redirect('/dashboard?reason=feature-not-available');
  }

  if (!isAdminRole(membership.role)) {
    redirect('/dashboard?reason=insufficient-permissions');
  }

  const access = await resolveEsignPlanAccess(membership, communityId);
  if (access === 'read') {
    return (
      <EsignPageShell
        communityId={communityId}
        viewerUserId={viewer.id}
        viewerEmail={viewer.email}
        canManage={false}
      />
    );
  }

  // Only what the list shows crosses to the client.
  const starterForms = listStarterForms(membership.communityType, membership.isDemo).map(
    ({ key, name, summary, availability }) => ({ key, name, summary, availability }),
  );

  return (
    <FeatureGate feature="hasEsign" communityId={communityId}>
      <EsignPageShell
        communityId={communityId}
        viewerUserId={viewer.id}
        viewerEmail={viewer.email}
        starterForms={starterForms}
      />
    </FeatureGate>
  );
}
