'use client';

import React, { useState } from 'react';
import {
  CreditCard,
  ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionFooter,
  SectionHeader,
  SectionRow,
  SectionLinkRow,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AlertBanner } from '@propertypro/ui/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { useReauth } from '@/hooks/use-reauth';
import { useMyRootless } from '@/hooks/use-claim-root';
import { ReauthModal } from '@/components/auth/reauth-modal';
import { PageHeader } from '@/components/shared/page-header';

import { PLAN_FEATURES, LEGACY_PLAN_ALIASES } from '@propertypro/shared';

// ── Plan display mapping (derived from PLAN_FEATURES + legacy aliases) ──

const PLAN_DISPLAY: Record<string, { name: string; price: string }> = {
  // Current plan IDs
  ...Object.fromEntries(
    Object.entries(PLAN_FEATURES).map(([id, config]) => [
      id,
      { name: config.displayName, price: `$${config.monthlyPriceUsd}/mo` },
    ]),
  ),
  // Legacy plan IDs → resolve to their new plan's display info
  ...Object.fromEntries(
    Object.entries(LEGACY_PLAN_ALIASES).map(([legacyId, newId]) => [
      legacyId,
      {
        name: PLAN_FEATURES[newId].displayName,
        price: `$${PLAN_FEATURES[newId].monthlyPriceUsd}/mo`,
      },
    ]),
  ),
};

// ── Subscription status display config ──

interface StatusDisplay {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

const STATUS_DISPLAY: Record<string, StatusDisplay> = {
  active: { label: 'Active', variant: 'success' },
  trialing: { label: 'Trialing', variant: 'info' },
  past_due: { label: 'Past Due', variant: 'warning' },
  canceled: { label: 'Canceled', variant: 'danger' },
  unpaid: { label: 'Unpaid', variant: 'danger' },
  incomplete: { label: 'Incomplete', variant: 'warning' },
  incomplete_expired: { label: 'Expired', variant: 'danger' },
  paused: { label: 'Paused', variant: 'neutral' },
};

function getStatusDisplay(status: string | null): StatusDisplay {
  if (!status) return { label: 'Unknown', variant: 'neutral' };
  return STATUS_DISPLAY[status] ?? { label: status, variant: 'neutral' };
}

// The status words are this map's; the glyph kind is the variant's mark.
const GLYPH_FOR_VARIANT: Record<StatusDisplay['variant'], StatusGlyphKind> = {
  success: 'done',
  info: 'in-progress',
  warning: 'attention',
  danger: 'overdue',
  neutral: 'not-started',
};

// ── Read-only notice (R3-03) ──

/**
 * Explains to a member who cannot manage billing why, and what to do about it.
 *
 * The property-manager case is the one that matters. After R3-03 a PM in a
 * community whose root seat is VACANT can no longer purchase, and nobody else
 * can either: the community is stuck until someone claims root. This notice
 * makes that recoverable in the place the user hit the wall.
 *
 * Deliberately NOT `ClaimRootBanner`: that component is dismissible and writes
 * a SHARED `claim-root-dismissed` sessionStorage key, so dismissing it once on
 * the dashboard would silently suppress it here too.
 */
function BillingReadOnlyNotice({ communityId, canView }: { communityId: number; canView: boolean }) {
  // `canView` gates the QUERY, not the copy: only the management tier can hold a
  // rootless property_manager membership, so a resident's list is always empty
  // and the request is skipped entirely.
  const { data: rootless } = useMyRootless(canView);
  const isRootlessHere = (rootless ?? []).some((c) => c.id === communityId);

  return isRootlessHere ? (
    <Section aria-labelledby="billing-claim-root">
      <SectionHeader id="billing-claim-root" title="No root manager yet" />
      <p className="px-4 py-3 text-sm text-content-secondary">
        This community doesn&apos;t have a root manager yet, so nobody can change billing. As a
        property manager, you can claim it.
      </p>
      <SectionFooter>
        <Button asChild size="sm">
          <Link href="/dashboard/claim-root">Claim root manager</Link>
        </Button>
      </SectionFooter>
    </Section>
  ) : (
    <p className="text-sm text-content-secondary">
      Contact your community&apos;s root manager to make changes to the billing plan.
    </p>
  );
}

// ── Props ──

interface BillingPageClientProps {
  communityId: number;
  communityName: string;
  subscriptionPlan: string | null;
  subscriptionStatus: string | null;
  /** Live billing interval read from the active Stripe subscription. */
  subscriptionInterval: 'month' | 'year' | null;
  stripeCustomerId: string | null;
  paymentFailedAt: string | null;
  /**
   * Management tier — sees plan, status and interval. R3-03: a property
   * manager keeps this after losing the actions, because hiding billing from
   * them would make the capability loss invisible.
   */
  canView: boolean;
  /** Root-only — gates every action. Mirrors `requireRootManager` on the routes. */
  canManage: boolean;
  /** True when /billing/portal or change-plan bounced a non-root back here. */
  bouncedFromRootGate?: boolean;
  /** The Settings menu, built on the server from the membership. */
  menu?: React.ReactNode;
}

const HEADER_DESCRIPTION = "Your community's plan and subscription.";

/** The frame with no community to read: no menu, a sentence naming what is missing. */
export function BillingNoCommunityPage() {
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Billing"
          description={HEADER_DESCRIPTION}
          icon={<CreditCard aria-hidden="true" />}
        />
      }
    >
      <p className="text-sm text-content-secondary">
        Provide a communityId to view billing information.
      </p>
    </PageLayout>
  );
}

// ── Component ──

export function BillingPageClient({
  communityId,
  communityName,
  subscriptionPlan,
  subscriptionStatus,
  subscriptionInterval,
  stripeCustomerId,
  paymentFailedAt,
  canView,
  canManage,
  bouncedFromRootGate = false,
  menu,
}: BillingPageClientProps) {
  const plan = subscriptionPlan ? PLAN_DISPLAY[subscriptionPlan] : null;
  const status = getStatusDisplay(subscriptionStatus);

  const portalUrl = `/billing/portal?communityId=${communityId}`;
  const changePlanUrl = `/settings/billing/change-plan?communityId=${communityId}`;
  const hasStripe = !!stripeCustomerId;
  const intervalLabel =
    subscriptionInterval === 'year'
      ? 'Billed annually'
      : subscriptionInterval === 'month'
        ? 'Billed monthly'
        : null;

  const [portalPending, setPortalPending] = useState(false);
  const router = useRouter();
  const { triggerReauth, isOpen: reauthOpen, onCancel: reauthCancel, verify: reauthVerify } = useReauth();

  async function openPortal() {
    if (portalPending) return;
    setPortalPending(true);
    const confirmed = await triggerReauth();
    if (confirmed) {
      router.push(portalUrl);
    } else {
      setPortalPending(false);
    }
  }

  const portalActions = [
    { label: 'View invoices', description: 'See past invoices and receipts' },
    { label: 'Update payment method', description: 'Change your card or bank account' },
    { label: 'Cancel subscription', description: 'Cancel with a 30-day grace period' },
  ];

  // Short verb on the button; the row's label rides in the accessible name
  // (visible text "Open" is contained in it), so the buttons stay distinguishable.
  const portalButton = (label: string) => (
    <Button
      type="button"
      variant="outline"
      onClick={openPortal}
      disabled={portalPending}
      aria-label={`Open: ${label}`}
    >
      Open
      <ExternalLink aria-hidden="true" />
    </Button>
  );

  const banner =
    paymentFailedAt || bouncedFromRootGate ? (
      <div className="space-y-3">
        {paymentFailedAt && (
          <AlertBanner
            status="danger"
            title={`Payment failed on ${new Date(paymentFailedAt).toLocaleDateString('en-US', {
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}`}
            description="Please update your payment method to avoid service interruption."
            action={
              hasStripe && canManage ? (
                <Button type="button" onClick={openPortal} disabled={portalPending}>
                  Update payment method
                  <ExternalLink aria-hidden="true" />
                </Button>
              ) : undefined
            }
          />
        )}
        {bouncedFromRootGate && (
          <AlertBanner
            status="info"
            role="status"
            title="Only the root manager can change billing for this community."
          />
        )}
      </div>
    ) : undefined;

  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Billing"
          description={HEADER_DESCRIPTION}
          icon={<CreditCard aria-hidden="true" />}
        />
      }
      banner={banner}
      menu={menu}
    >
      <Section aria-labelledby="billing-current-plan">
        <SectionHeader id="billing-current-plan" title="Current plan" />
        {plan ? (
          <>
            <SectionRow label="Plan" description={plan.price} control={<span className="text-base font-medium text-content">{plan.name}</span>} />
            <SectionRow
              label="Status"
              control={
                <StatusGlyph kind={GLYPH_FOR_VARIANT[status.variant]} label={status.label} />
              }
            />
            {intervalLabel && (
              <SectionRow label="Billing" control={<span className="text-sm text-content">{intervalLabel}</span>} />
            )}
          </>
        ) : (
          /* No plan: either never provisioned, or canceled (which nulls
             subscriptionPlan). Admins get a real purchase CTA. */
          <div className="space-y-2 px-4 py-3">
            <p className="text-sm text-content-secondary">
              {canManage
                ? "This community doesn't have an active subscription yet."
                : 'No subscription plan found for this community.'}
            </p>
            {canManage && (
              <p className="text-sm text-content-secondary">
                Pick a plan to unlock the full platform for {communityName}.
              </p>
            )}
          </div>
        )}
        {!plan && canManage && (
          <SectionFooter>
            <Button asChild size="sm">
              <Link href={changePlanUrl}>Choose a plan</Link>
            </Button>
          </SectionFooter>
        )}
      </Section>

      {/* Billing actions: the root manager only, and the portal ones only with Stripe. */}
      {canManage && (plan || hasStripe) && (
        <Section aria-labelledby="billing-actions">
          <SectionHeader id="billing-actions" title="Billing actions" />
          {plan && (
            <SectionLinkRow
              href={changePlanUrl}
              title="Change plan"
              description="Switch plan or billing interval"
              linkComponent={Link}
            />
          )}
          {hasStripe && (
            <>
              {/* As before: Manage subscription only alongside a plan. */}
              {plan && (
                <SectionRow
                  label="Manage subscription"
                  description="Open the Stripe billing portal"
                  control={portalButton('Manage subscription')}
                />
              )}
              {portalActions.map((action) => (
                <SectionRow
                  key={action.label}
                  label={action.label}
                  description={action.description}
                  control={portalButton(action.label)}
                />
              ))}
            </>
          )}
        </Section>
      )}

      {/* Read-only notice — everyone who can see billing but not act on it.
          Deliberately NOT gated on `hasStripe`: a community with no Stripe
          customer is exactly the case where someone needs to be told who can
          set billing up. */}
      {!canManage && <BillingReadOnlyNotice communityId={communityId} canView={canView} />}
      <ReauthModal isOpen={reauthOpen} onCancel={reauthCancel} verify={reauthVerify} />
    </PageLayout>
  );
}
