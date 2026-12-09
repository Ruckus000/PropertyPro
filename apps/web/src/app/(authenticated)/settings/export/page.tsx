// page-template: delegated to apps/web/src/components/settings/export-page.tsx
import { headers } from 'next/headers';
import { ExportPage } from '@/components/settings/export-page';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { settingsMenuFor } from '@/lib/settings/settings-menu';
import { hasBoardDesignation } from '@propertypro/shared';

/**
 * P4-64: Community data export page.
 *
 * Quick CSV export (residents, documents, maintenance requests, announcements)
 * and the full archive job, on the settings template.
 *
 * Uses resolveCommunityContext for consistent tenant resolution
 * across all authenticated pages.
 */
export default async function ExportSettingsPage({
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
    return <ExportPage />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);

  // Mirrors `requireExportPermission` on the routes. The ROUTES are the
  // enforcement point — this only avoids rendering controls that would 403.
  // Both exports are management/board-only: the quick CSV still carries every
  // resident's contact details, so it is not a lesser surface than the archive.
  const canExport =
    membership.isAdmin || hasBoardDesignation(membership.designation);

  return (
    <ExportPage
      menu={settingsMenuFor(membership)}
      communityId={context.communityId}
      canExport={canExport}
    />
  );
}
