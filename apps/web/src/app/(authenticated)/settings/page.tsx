// page-template: delegated to apps/web/src/components/settings/settings-page.tsx
import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { SettingsPage } from '@/components/settings/settings-page';
import { settingsMenuFor } from '@/lib/settings/settings-menu';
import { checkPermissionV2 } from '@/lib/db/access-control';
import { getEffectiveFeatures, resolvePlanId } from '@propertypro/shared';
import { users } from '@propertypro/db';
import { eq } from '@propertypro/db/filters';
// The `users` table has no community_id to scope by, and this reads exactly one
// row — the signed-in user's own — for their phone number. Same shape and same
// reason as settings/account/page.tsx.
// AUTHZ: settings page — single-row read of the SIGNED-IN user's own record.
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { isSmsDispatchGloballyEnabled } from '@/lib/sms/dispatch-flag';

/**
 * Settings page — personal preferences for every member, community settings
 * for managers. This file decides who sees what; `SettingsPage` (components/settings/
 * settings-page.tsx) owns the settings template: the section menu and one `Section`
 * per group of settings.
 *
 * Uses resolveCommunityContext for consistent tenant resolution
 * across all authenticated pages.
 *
 * RBAC note: The RBAC matrix's 'settings' resource governs community-level
 * settings (branding, configuration), not personal notification preferences.
 * All community members can manage their own notification preferences
 * regardless of role. When community-level settings are added to this page,
 * gate those sections with checkPermission(role, communityType, 'settings', 'read').
 */
export default async function SettingsRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (!context.communityId) {
    // Defense in depth — middleware should already have redirected an
    // authenticated user with no tenant context to /select-community. If we
    // somehow reach this branch (e.g. middleware bypass on a static export),
    // bounce to the picker rather than rendering a broken placeholder.
    // Preserve the incoming query string so the picker can hand the user back
    // to e.g. /settings?tab=notifications instead of bare /settings.
    const incomingSearch = toUrlSearchParams(resolvedSearchParams).toString();
    const returnTo = incomingSearch ? `/settings?${incomingSearch}` : '/settings';
    redirect(`/select-community?returnTo=${encodeURIComponent(returnTo)}`);
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);
  const canReadMeetings = checkPermissionV2(
    membership.role,
    membership.communityType,
    'meetings',
    'read',
    {
      isUnitOwner: membership.isUnitOwner,
    },
  );
  const canReadFinances = checkPermissionV2(
    membership.role,
    membership.communityType,
    'finances',
    'read',
    {
      isUnitOwner: membership.isUnitOwner,
    },
  );

  // SMS consent is shown only where a text could actually be sent: the
  // per-community legal gate AND the deployment-wide env floor must both be on.
  // Offering to collect TCPA consent for a channel that cannot dispatch is
  // worse than offering nothing — it records a consent the resident gave for a
  // service they will never receive.
  const smsAvailable = membership.smsDispatchEnabled && isSmsDispatchGloballyEnabled();
  let currentPhone: string | null = null;
  let phoneVerified = false;
  if (smsAvailable) {
    const rows = await createUnscopedClient()
      .select({ phone: users.phone, phoneVerifiedAt: users.phoneVerifiedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    currentPhone = rows[0]?.phone ?? null;
    phoneVerified = rows[0]?.phoneVerifiedAt != null;
  }

  const features = getEffectiveFeatures(
    membership.communityType,
    resolvePlanId(membership.subscriptionPlan),
  );
  const showTenantAccess = membership.isAdmin && membership.communityType !== 'apartment';

  return (
    <SettingsPage
      communityId={context.communityId}
      communityType={membership.communityType}
      communityName={membership.communityName}
      // The menu lists exactly the sections this member will see.
      menu={settingsMenuFor(membership)}
      isAdmin={membership.isAdmin}
      // Electronic-notice consent is an owner's statutory choice (§718.112(2)(d), §720.303).
      showNoticeConsent={membership.role === 'resident' && membership.isUnitOwner}
      showTenantAccess={showTenantAccess}
      showSnowbirdDigest={features.hasSnowbirdDigest}
      smsAvailable={smsAvailable}
      currentPhone={currentPhone}
      phoneVerified={phoneVerified}
      reminderVisibility={{
        meetings: canReadMeetings,
        personalAssessments:
          canReadFinances && membership.role === 'resident' && membership.isUnitOwner,
        communityAssessments: canReadFinances && membership.isAdmin,
      }}
      showInsuranceAlerts={membership.isAdmin && features.hasInsuranceHub}
    />
  );
}
