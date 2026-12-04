// page-template: delegated to apps/web/src/components/compliance/compliance-command-center.tsx
/**
 * Compliance page.
 *
 * Route: /communities/[id]/compliance
 * Auth: community membership + compliance:read permission required.
 * Feature gate: hasCompliance must be true (condo/HOA only).
 *
 * Renders ComplianceCommandCenter (the redesigned layout) for all visitors.
 */
import { redirect } from 'next/navigation';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import {
  getFeaturesForCommunity,
  postingClockApplies,
  requiredSectionStatute,
  unitThreshold,
} from '@propertypro/shared';
import { checkPermissionV2 } from '@/lib/db/access-control';
import ComplianceCommandCenter, {
  type BelowPostingThreshold,
} from '@/components/compliance/compliance-command-center';
import { getCommunityUnitCount } from '@/lib/services/community-profile-service';
import { ensureChecklistForManagerPage } from '@/lib/compliance/ensure-checklist-for-page';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CompliancePage({ params }: PageProps) {
  const { id } = await params;
  const communityId = Number(id);
  if (!Number.isFinite(communityId) || communityId <= 0) {
    redirect('/dashboard?reason=invalid-selection');
  }

  let userId: string;
  try {
    userId = await requireAuthenticatedUserId();
  } catch {
    redirect('/auth/login');
  }

  const membership = await requireCommunityMembership(communityId, userId);

  const features = getFeaturesForCommunity(membership.communityType);
  if (!features.hasCompliance) {
    redirect('/dashboard?reason=feature-not-available');
  }

  const opts = { isUnitOwner: membership.isUnitOwner };
  if (!checkPermissionV2(membership.role, membership.communityType, 'compliance', 'read', opts)) {
    redirect('/dashboard?reason=insufficient-permissions');
  }

  // Compliance is never empty: make sure the record list exists (manager,
  // entitled, not a support session; audit F-10).
  await ensureChecklistForManagerPage(communityId, membership);

  const canWrite = checkPermissionV2(
    membership.role, membership.communityType, 'compliance', 'write', opts,
  );
  // Below the website rule's size threshold the API drops the posting clock
  // (see `postingClockApplies`); the page says why, once.
  const unitCount = await getCommunityUnitCount(communityId);
  const subject = { communityType: membership.communityType, unitCount };
  const threshold = unitThreshold(membership.communityType);
  const statute = requiredSectionStatute(membership.communityType);
  const belowPostingThreshold: BelowPostingThreshold | null =
    !postingClockApplies(subject) && unitCount !== null && threshold && statute
      ? { unitCount, ...threshold, statute }
      : null;

  return (
    <ComplianceCommandCenter
      communityId={communityId}
      isAdmin={membership.isAdmin}
      designation={membership.designation}
      canWrite={canWrite}
      belowPostingThreshold={belowPostingThreshold}
      timeZone={membership.timezone}
      communityType={membership.communityType}
    />
  );
}
