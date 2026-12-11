// page-template:exempt — editor frame (page-anatomy spec §10)
/**
 * Website editor v3 — route entry.
 *
 * Route: /pm/website-editor?communityId=X
 *
 * This is the only website editor. The stacked-form predecessor at
 * /pm/settings/website is retired; that path now redirects here, and the
 * `SITE_EDITOR_V3_ENABLED` flag that gated the rollout is gone with it.
 *
 * The path stays under `/pm` deliberately: that prefix is in
 * `PROTECTED_PATH_PREFIXES` (apps/web/src/lib/middleware/public-host-routes.ts),
 * so middleware session protection applies to this route.
 *
 * ## Authorization
 *
 * Middleware guarantees a session and nothing more. Role, tenancy, plan and
 * subscription state are all enforced here.
 */
import { redirect } from 'next/navigation';
import { captureMessage } from '@sentry/nextjs';
import type { SearchParams } from 'next/dist/server/request/search-params';
import { resolveLifecycleState, isEntitledState } from '@propertypro/shared';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { hasRole, PM_MANAGER_ROLES } from '@/lib/api/role-guard';
import { getEffectiveFeaturesForPage } from '@/lib/middleware/plan-guard';
import { getPageShellContext } from '@/lib/request/page-shell-context';
import { buildCommunityUrl } from '@/lib/utils/community-url';
import { getBrandingForCommunity, getCommunityPublicInfo } from '@/lib/api/branding';
import { EditorFrame } from '@/components/pm/site-editor-v3/EditorFrame';
import { EditorRoot } from '@/components/pm/site-editor-v3/EditorRoot';
import { parseEditorLocation } from '@/components/pm/site-editor-v3/settings/settings-tabs';
import { loadCanvasContext } from '@/lib/site-editor/load-canvas-context';
import { listThemePresets } from '@/lib/db/theme-preset-catalog';
import { listSitePages, toSitePageSummary } from '@/lib/services/site-pages-service';
import { getCommunityUnitCount } from '@/lib/services/community-profile-service';
import { loadSiteQuotaBytes } from '@/lib/services/site-settings-service';
import { resolveAssetsBytesUsed } from '@/lib/site-assets/quota';
import type { SitePageSummary } from '@/hooks/use-site-pages';
import {
  resolveFooterSettings,
  resolveSiteSettings,
} from '@/lib/site-editor/site-settings';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * The seed, or `[]` if it could not be read.
 *
 * Swallowing the failure is deliberate. This read is new to a route that has
 * worked without it since Phase 2, and letting it throw would turn any pages
 * hiccup — a lock timeout, a slow transaction — into a dead editor for a PM who
 * may only have come to change a phone number. `[]` degrades to the pre-11b-3
 * behaviour (no page id sent, the server defaults to home) and the Pages panel
 * still fetches its own list, so the manager sees a real error where the pages
 * actually live rather than an error boundary over the whole editor. It is the
 * same trade the canvas already makes with a null `canvasContext`.
 *
 * It is NOT swallowed silently, though. The degraded mode is the quiet kind —
 * the editor loads, looks right, and every block write falls back to the home
 * page — so a bare `catch {}` would hide it for as long as nobody happened to
 * notice their edits landing on the wrong page. Sentry gets a warning.
 */
async function loadInitialPages(communityId: number): Promise<SitePageSummary[]> {
  try {
    const pages = await listSitePages(communityId, { includeDrafts: true });
    return pages.map(toSitePageSummary);
  } catch (error) {
    captureMessage('site_editor_pages_seed_failure', {
      level: 'warning',
      extra: {
        communityId,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    return [];
  }
}

export default async function WebsiteEditorV3Page({ searchParams }: PageProps) {
  const params = await searchParams;
  const rawId = Number(params['communityId']);
  if (!Number.isInteger(rawId) || rawId <= 0) {
    redirect('/pm/dashboard/communities?reason=invalid-selection');
  }
  const communityId = rawId;
  // `?mode=advanced`, `?item=look`, `?publish=1` and `?view=settings&tab=<id>`
  // say where the editor opens (the website overview links to each). Nothing
  // here is trusted: an unknown value falls back to the default, and the
  // community, role and plan checks below apply to this URL like any other.
  const location = parseEditorLocation({
    mode: params['mode'],
    view: params['view'],
    tab: params['tab'],
    item: params['item'],
    publish: params['publish'],
  });
  // The settings that save at once (General, Notice, Address & domain, Search
  // & sharing, Access) moved to the website overview's Settings tab. Old links
  // and Help screenshots still name them; the overview runs its own gates, and
  // only the validated community id is carried.
  if (location.settingsMoved) {
    redirect(`/pm/website?communityId=${communityId}&tab=settings`);
  }

  let userId: string;
  try {
    userId = await requireAuthenticatedUserId();
  } catch {
    redirect('/auth/login');
  }

  const membership = await requireCommunityMembership(communityId, userId!);
  if (!hasRole(membership, PM_MANAGER_ROLES)) {
    redirect('/pm/dashboard/communities?reason=invalid-selection');
  }

  const [
    features,
    shellContext,
    communityInfo,
    canvasContext,
    branding,
    siteQuotaBytes,
    unitCount,
    presets,
  ] = await Promise.all([
    getEffectiveFeaturesForPage(communityId, membership.communityType),
    // Only for the signed-in user's display name. Everything community-scoped
    // comes from `membership` — see the lifecycle note below.
    getPageShellContext(),
    getCommunityPublicInfo(communityId),
    loadCanvasContext(communityId),
    // Phase 8. Free: `getBrandingForCommunity` is React.cache'd and
    // `loadCanvasContext` above already reads it, so this resolves from the
    // same request-scoped result rather than issuing a second SELECT.
    getBrandingForCommunity(communityId),
    // The storage half of the seeded site-settings record. The editor shows no
    // storage meter (that is on the website overview's Settings tab), but the
    // seed is one shared query record, so it carries what a refetch returns.
    // Usage comes from the cached `branding` read below; the quota needs the
    // plan, a lookup of its own. Through the service's degrading helper, not
    // the raw lookup: a hiccup there leaves the record usage-only rather than
    // taking the whole editor down for a manager who came to move a block (the
    // same trade `loadInitialPages` makes).
    loadSiteQuotaBytes(communityId),
    // v4 Phase 2b: decides whether Florida's website rules apply at all.
    // `null` = unknown (pre-0081 rows the backfill could not recover).
    getCommunityUnitCount(communityId),
    // v4 Phase 4: the Design panel's colour sets.
    listThemePresets(),
  ]);

  if (!features.hasSiteEditor) {
    redirect('/pm/dashboard/communities?reason=feature-unavailable');
  }

  // Lapsed-community route gate (gap analysis §9 row 4). Rather than render the
  // shell's billing banners inside a full-bleed editor, a lapsed community never
  // reaches the editor at all. This mirrors `requireEntitledForAdminRead` for
  // API routes, but redirects instead of throwing — a 403 thrown from a page
  // renders an error boundary, which is the wrong affordance for "your
  // subscription needs attention".
  //
  // The subscription fields come from `membership`, NOT from the shell context.
  // The PM portal carries no tenant header, so `getPageShellContext()` resolves
  // to a null community and null subscription state — gating on it would check
  // no community at all and let every lapsed community straight through.
  // `requireCommunityMembership` already loaded the *target* community's row.
  const lifecycleState = resolveLifecycleState({
    subscriptionStatus: membership.subscriptionStatus,
    subscriptionCanceledAt: membership.subscriptionCanceledAt,
    freeAccessExpiresAt: membership.freeAccessExpiresAt,
  });
  if (!isEntitledState(lifecycleState)) {
    redirect('/pm/dashboard/communities?reason=subscription-lapsed');
  }

  // Phase 11b-3. Read AFTER the role / feature / lifecycle gates above, not
  // inside the `Promise.all`, and it is not a micro-optimisation: `listSitePages`
  // takes a `FOR UPDATE` lock on the community row and CREATES the home page if
  // the community has none. Doing that in parallel with the gates would mean a
  // manager without the site feature, or a lapsed community, wrote a page row on
  // the way to being redirected away. The cost is one serial round-trip on a
  // route that already makes six.
  //
  // The lock is accepted, and it is NO LONGER taken on every list — that claim
  // stood here after the lock-free refactor made it false. `listSitePages` now
  // reads without a lock on the common path and takes `FOR UPDATE` only on the
  // branch that WRITES: a community with no home page yet. So this read locks
  // once, on a community's very first touch, and never again. That branch is
  // what stops two concurrent first-touches racing to insert the home page and
  // failing the partial unique index with an opaque 500. Both halves are pinned
  // by the `the community lock` describe in `site-pages.integration.test.ts`,
  // which races two connections.
  //
  // Seeded rather than left to the client because `EditorRoot` needs the page id
  // on its FIRST paint — see `EditorRootProps.initialPages`.
  const initialPages = await loadInitialPages(communityId);

  return (
    <EditorFrame
      communityId={communityId}
      communityName={membership.communityName}
      communityType={membership.communityType}
      role={membership.role}
      isUnitOwner={membership.isUnitOwner}
      designation={membership.designation}
      features={features}
      plan={membership.subscriptionPlan}
    >
      <EditorRoot
        communityId={communityId}
        communityName={membership.communityName}
        publicSiteUrl={communityInfo ? buildCommunityUrl(communityInfo.slug, '/') : null}
        hasSiteCustomCss={features.hasSiteCustomCss}
        // Gates three rows inside the Add panel, not the panel.
        hasPolishBlocks={features.hasSitePolishBlocks}
        canvasContext={canvasContext}
        // Phase 7. Both derived from the `getCommunityPublicInfo` read above, so
        // the notice panel and the phone-gate fast path open with real state and
        // no extra query. `hasPublishedSite` is only a UI affordance — the route
        // refuses the write independently (409) whatever this says.
        hasPublishedSite={communityInfo?.sitePublishedAt != null}
        initialNotice={
          communityInfo?.urgentNoticeText
            ? {
                text: communityInfo.urgentNoticeText,
                expiresAt: communityInfo.urgentNoticeExpiresAt?.toISOString() ?? null,
                setAt: null,
              }
            : null
        }
        // Phase 8. Same trick as the notice: derived from reads already made,
        // so the canvas footer paints real values instead of a spinner. The
        // resolvers are total, so malformed branding yields defaults here
        // rather than throwing during render.
        siteIdentity={{
          name: membership.communityName,
          slug: communityInfo?.slug ?? '',
          communityType: membership.communityType as 'condo_718' | 'hoa_720' | 'apartment',
        }}
        unitCount={unitCount}
        // The route is admin-only too; this only decides whether to OFFER it.
        canEditUnitCount={membership.isAdmin}
        initialSiteSettings={{
          settings: resolveSiteSettings(branding),
          footer: resolveFooterSettings(branding),
          storage: {
            assetsBytesUsed: resolveAssetsBytesUsed(branding),
            quotaBytes: siteQuotaBytes,
          },
        }}
        // The Design panel's colour sets. The look itself is read client-side
        // (`useSiteDesign`), because it is drafted and changes while the editor
        // is open.
        presets={presets}
        initialPages={initialPages}
        initialView={location.view}
        initialSettingsTab={location.tab}
        initialMode={location.mode}
        initialItem={location.item}
        openPublishOnLoad={location.openPublish}
      />
    </EditorFrame>
  );
}
