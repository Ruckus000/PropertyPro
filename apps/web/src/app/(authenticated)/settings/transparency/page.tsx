// page-template: delegated to apps/web/src/components/settings/transparency-page.tsx
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { communities, createScopedClient } from '@propertypro/db';
import { getFeaturesForCommunity } from '@propertypro/shared';
import { TransparencyPage } from '@/components/settings/transparency-page';
import { settingsMenuFor } from '@/lib/settings/settings-menu';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { requirePermission } from '@/lib/db/access-control';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TransparencySettingsPage({ searchParams }: Props) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (!context.communityId) {
    return <TransparencyPage />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);

  const features = getFeaturesForCommunity(membership.communityType);
  if (!features.hasTransparencyPage) {
    notFound();
  }

  requirePermission(membership, 'settings', 'read');

  const scoped = createScopedClient(context.communityId);
  const rows = await scoped.query(communities);
  const community = rows.find((row) => row['id'] === context.communityId);
  const slug = community?.['slug'];
  if (!community || typeof slug !== 'string') {
    notFound();
  }

  return (
    <TransparencyPage
      menu={settingsMenuFor(membership)}
      communityId={context.communityId}
      subdomain={slug}
    />
  );
}
