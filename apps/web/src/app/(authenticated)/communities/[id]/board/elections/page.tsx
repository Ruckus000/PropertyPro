// page-template: delegated to apps/web/src/components/board/board-chrome.tsx
import { redirect } from 'next/navigation';
import { requirePageAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership } from '@/lib/request/page-community-context';
import { BoardElectionsPending } from '@/components/board/board-elections-pending';
import { BoardElectionsPanel } from '@/components/board/board-elections-panel';
import { canActAsBoard, requirePermission } from '@/lib/db/access-control';
import { getEffectiveFeaturesForPage } from '@/lib/middleware/plan-guard';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function BoardElectionsPage({ params }: PageProps) {
  const { id } = await params;
  const communityId = Number(id);
  const userId = await requirePageAuthenticatedUserId();
  const membership = await requirePageCommunityMembership(communityId, userId);

  // Type AND plan: `hasVoting` is Professional-only, the same check the API's
  // requireElectionsEnabled makes.
  const features = await getEffectiveFeaturesForPage(communityId, membership.communityType);

  // Apartments have the Board (polls and forums), but never the statutory
  // election feature, and a condo below Professional does not have it either.
  // Send a stale/direct election URL to the Board's real entry point instead
  // of implying attorney review could enable it.
  if (!features.hasVoting) {
    redirect(`/communities/${communityId}/board/polls`);
  }

  if (!membership.electionsAttorneyReviewed) {
    return <BoardElectionsPending communityId={communityId} />;
  }

  requirePermission(membership, 'elections', 'read');

  return (
    <BoardElectionsPanel
      communityId={communityId}
      isAdmin={membership.isAdmin}
      canAdminister={canActAsBoard(membership)}
      userId={userId}
    />
  );
}
