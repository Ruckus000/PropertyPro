// breadcrumbs:exempt — delegated to apps/web/src/components/esign/starter/starter-send-page.tsx
// page-template: delegated to apps/web/src/components/esign/starter/starter-send-page.tsx
/**
 * Send a starter form to one resident.
 *
 * Route: /esign/templates/starter/[key]?communityId=X[&fromRequestId=Z]
 * Auth: admin roles only. Feature gate: hasEsign.
 *
 * Only a form this community may send opens: one offered to its kind, whose
 * words an attorney approved, or a draft in a demo community. Anything else is
 * a 404, as a form that does not exist would be. `fromRequestId` is "Send
 * again": the values that request was sent with, read in this community only,
 * so another community's id finds nothing and the empty form opens.
 */
import { notFound, redirect } from 'next/navigation';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { getFeaturesForCommunity, isAdminRole } from '@propertypro/shared';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { FeatureGate } from '@/components/billing/feature-gate';
import { StarterSendPage } from '@/components/esign/starter/starter-send-page';
import { findStarterSendAgain, listStarterForms } from '@/lib/services/esign/starter-render';

interface PageProps {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}

export default async function StarterFormSendRoute({ params, searchParams }: PageProps) {
  const [{ key }, query] = await Promise.all([params, searchParams]);
  const communityId = Number(query['communityId']);
  if (!Number.isInteger(communityId) || communityId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }

  let userId: string;
  try {
    userId = await requireAuthenticatedUserId();
  } catch {
    redirect('/auth/login');
  }

  const membership = await requireCommunityMembership(communityId, userId);
  if (!getFeaturesForCommunity(membership.communityType).hasEsign) {
    redirect('/dashboard?reason=feature-not-available');
  }
  if (!isAdminRole(membership.role)) {
    redirect('/dashboard?reason=insufficient-permissions');
  }

  const form = listStarterForms(membership.communityType, membership.isDemo).find((candidate) => candidate.key === key);
  if (!form) notFound();

  const rawFrom = Number(query['fromRequestId']);
  const again =
    Number.isInteger(rawFrom) && rawFrom > 0 ? await findStarterSendAgain(communityId, rawFrom) : null;

  return (
    <FeatureGate feature="hasEsign" communityId={communityId}>
      <StarterSendPage communityId={communityId} form={form} initial={again?.key === key ? again : null} />
    </FeatureGate>
  );
}
