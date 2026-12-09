// page-template: delegated to apps/web/src/components/settings/billing-page-client.tsx
import React from 'react';
import { headers } from 'next/headers';
import { communities, createScopedClient } from '@propertypro/db';
import { eq } from '@propertypro/db/filters';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { getActiveSubscriptionInterval } from '@/lib/services/stripe-service';
import { canManageBilling, canViewBilling } from '@propertypro/shared';
import { BillingNoCommunityPage, BillingPageClient } from '@/components/settings/billing-page-client';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { settingsMenuFor } from '@/lib/settings/settings-menu';

/**
 * Settings → Billing page (B-02/B-03/B-04).
 *
 * Server component that reads community billing fields and passes
 * them to the client component for display. Admin-only — all community
 * members can view their plan, but only admins see the full billing card.
 */
export default async function BillingPage({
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
    return <BillingNoCommunityPage />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(context.communityId, userId);

  // Fetch billing fields from the community row
  const scoped = createScopedClient(context.communityId);
  const rows = await scoped.selectFrom(
    communities,
    {},
    eq(communities.id, context.communityId),
  );
  const community = rows[0] as Record<string, unknown> | undefined;

  const stripeSubscriptionId = (community?.['stripeSubscriptionId'] as string) ?? null;
  // Live-fetch the billing interval (month vs year) from Stripe — communities
  // doesn't store it. Best-effort: a Stripe outage shouldn't blank the page.
  const subscriptionInterval = stripeSubscriptionId
    ? await getActiveSubscriptionInterval(stripeSubscriptionId).catch(() => null)
    : null;

  // Every member may see the plan and status. Stripe internals may not reach a
  // non-manager's payload: the client uses the customer id only behind
  // `canManage`, and a resident cannot act on a payment failure.
  const canView = canViewBilling(membership.role);

  const billingData = {
    communityId: context.communityId,
    communityName: membership.communityName,
    subscriptionPlan: (community?.['subscriptionPlan'] as string) ?? null,
    subscriptionStatus: (community?.['subscriptionStatus'] as string) ?? null,
    subscriptionInterval,
    stripeCustomerId: canView ? ((community?.['stripeCustomerId'] as string) ?? null) : null,
    paymentFailedAt:
      canView && community?.['paymentFailedAt']
        ? new Date(community['paymentFailedAt'] as string).toISOString()
        : null,
    // R3-03 splits VIEW from MANAGE. `canView` is the whole management tier —
    // a property manager keeps sight of plan/status/interval. `canManage` is
    // root-only and gates every action, matching `requireRootManager` on the
    // routes behind them. Deriving both from the shared predicates keeps the
    // UI and the API from drifting apart.
    canView,
    canManage: canManageBilling(membership.role),
    // Set by /billing/portal and change-plan when they bounce a non-root back
    // here, so the page can explain the bounce instead of silently rendering.
    bouncedFromRootGate: resolvedSearchParams['forbidden'] === 'root',
  };

  // A viewer who cannot see Billing in the menu (a resident following a banner
  // here) gets the menu with no current item.
  const menu = (
    <SettingsMenu
      groups={settingsMenuFor(membership)}
      current={canView ? 'billing' : undefined}
    />
  );

  return <BillingPageClient {...billingData} menu={menu} />;
}
