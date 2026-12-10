// page-template: delegated to apps/web/src/components/dashboard/ClaimRootClient.tsx
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { ClaimRootClient } from '@/components/dashboard/ClaimRootClient';

/**
 * Dashboard → Claim root manager (role-v3 Phase 2b).
 *
 * Admin-tier members of a rootless community claim the root manager role here
 * (per-community or all at once). The same page renders a dispute section
 * when reached via `?dispute=<communityId>` (the `RootClaimedEmail` link
 * target) — closing the dispute loop. The interactive list + dispute card live
 * in `<ClaimRootClient>`, which owns the page layout; this server page owns auth.
 */
export default async function ClaimRootPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (!context.communityId) {
    redirect('/select-community');
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);

  // Claiming root is an admin-tier action; residents have nothing to claim.
  if (!membership.isAdmin) {
    redirect(`/dashboard?communityId=${context.communityId}`);
  }

  return <ClaimRootClient />;
}
