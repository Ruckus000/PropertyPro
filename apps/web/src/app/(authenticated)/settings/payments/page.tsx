// page-template: delegated to apps/web/src/components/settings/payments-page.tsx
import React from 'react';
import { headers } from 'next/headers';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { canManageBilling, getEffectiveFeatures, resolvePlanId } from '@propertypro/shared';
import { PaymentsPage } from '@/components/settings/payments-page';
import { settingsMenuFor } from '@/lib/settings/settings-menu';

/**
 * Settings → Payments. Managers only, and only where finance is on the plan:
 * the Connect and fee-policy routes refuse everyone else (`requireFinanceEnabled`,
 * `requireFinanceAdminWrite`), so the page says why instead of drawing a
 * "Failed to load". The routes stay the enforcement point; this decides what to draw.
 */
export default async function PaymentSettingsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (!context.communityId) {
    return <PaymentsPage access="no-community" />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);
  const menu = settingsMenuFor(membership);

  if (!membership.isAdmin) {
    return <PaymentsPage access="not-manager" communityId={context.communityId} menu={menu} />;
  }

  const features = getEffectiveFeatures(
    membership.communityType,
    resolvePlanId(membership.subscriptionPlan),
  );
  if (!features.hasFinance) {
    return (
      <PaymentsPage
        access="plan-locked"
        communityId={context.communityId}
        menu={menu}
        canChangePlan={canManageBilling(membership.role)}
      />
    );
  }

  return <PaymentsPage access="ok" communityId={context.communityId} menu={menu} />;
}
