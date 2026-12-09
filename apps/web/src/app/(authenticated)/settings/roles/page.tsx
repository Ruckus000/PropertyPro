// page-template: delegated to apps/web/src/components/settings/roles-page.tsx
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership } from '@/lib/request/page-community-context';
import { settingsMenuFor } from '@/lib/settings/settings-menu';
import { RolesPage } from '@/components/settings/roles-page';

/**
 * Settings → Roles & access (role-v3 Phase 2c).
 *
 * Root-only screen where the community's root manager promotes/removes
 * property managers, sets board designations, and transfers the root role.
 * Gated on `membership.role === 'root_manager'`; everyone else is bounced to
 * the dashboard. The interactive surface lives in `<RolesAccessClient>`; this
 * server page owns auth, and `<RolesPage>` the page frame.
 */
export default async function RolesAccessPage({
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

  const userId = await requirePageAuthenticatedUserId();
  const membership = await requirePageCommunityMembership(
    context.communityId,
    userId,
  );

  // Root-only screen — only the root manager can manage roles.
  if (membership.role !== 'root_manager') {
    redirect(`/dashboard?communityId=${context.communityId}`);
  }

  return (
    <RolesPage
      menu={settingsMenuFor(membership)}
      communityId={context.communityId}
      communityType={membership.communityType}
      currentRootUserId={userId}
      communityName={membership.communityName}
    />
  );
}
