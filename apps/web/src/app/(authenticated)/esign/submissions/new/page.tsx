// breadcrumbs:exempt — delegated to apps/web/src/components/esign/builder/esign-builder.tsx
// page-template: delegated to apps/web/src/components/esign/builder/esign-builder.tsx
/**
 * Send a document for signature — the four-step builder in send mode.
 *
 * Document → Recipients → Place fields → Review & send. With `?templateId=`
 * the builder is seeded from that template and opens on the recipients step,
 * since the names and emails are what a template cannot supply.
 *
 * "Send Again" on a finished request links here with `fromRequestId`, which
 * starts from that request's document, people, layout and settings.
 *
 * Route: /esign/submissions/new?communityId=X[&templateId=Y][&fromRequestId=Z]
 * Auth: admin roles only.
 * Feature gate: hasEsign must be true.
 */
import { redirect } from 'next/navigation';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { isAdminRole, getFeaturesForCommunity } from '@propertypro/shared';
import { EsignBuilder } from '@/components/esign/builder/esign-builder';
import { FeatureGate } from '@/components/billing/feature-gate';
import { findStarterOfRequest } from '@/lib/services/esign/starter-render';

interface PageProps {
  searchParams: Promise<SearchParams>;
}

export default async function NewSubmissionPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const rawId = Number(params['communityId']);

  if (!Number.isInteger(rawId) || rawId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }

  const communityId = rawId;

  // "Send for signing" on a template links here with the template already
  // chosen. A malformed value is ignored — the builder simply starts at step 1.
  const rawTemplateId = Number(params['templateId']);
  const initialTemplateId =
    Number.isInteger(rawTemplateId) && rawTemplateId > 0 ? rawTemplateId : undefined;

  // A request to send again wins over a template. Same rule: malformed is ignored.
  const rawFromRequestId = Number(params['fromRequestId']);
  const fromRequestId =
    Number.isInteger(rawFromRequestId) && rawFromRequestId > 0 ? rawFromRequestId : undefined;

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

  // A starter form is drawn anew on its own page; its stored PDF is never a
  // source the builder may reuse (the send would refuse it anyway).
  if (fromRequestId !== undefined) {
    const starter = await findStarterOfRequest(communityId, fromRequestId);
    if (starter) {
      redirect(
        `/esign/templates/starter/${encodeURIComponent(starter.key)}?communityId=${communityId}&fromRequestId=${fromRequestId}`,
      );
    }
  }

  return (
    <FeatureGate feature="hasEsign" communityId={communityId}>
      <EsignBuilder
        communityId={communityId}
        mode="send"
        {...(fromRequestId !== undefined
          ? { fromRequestId }
          : initialTemplateId === undefined
            ? {}
            : { templateId: initialTemplateId })}
      />
    </FeatureGate>
  );
}
