// page-template: delegated to apps/web/src/components/finance/payments-resident-page.tsx and ./_components/AdminPaymentsTabs.tsx
import { redirect } from 'next/navigation';
import { createScopedClient, units } from '@propertypro/db';
import { getFeaturesForCommunity } from '@propertypro/shared';
import { checkPermissionV2 } from '@/lib/db/access-control';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { FeatureGate } from '@/components/billing/feature-gate';
import { PaymentsResidentPage } from '@/components/finance/payments-resident-page';
import { AdminPaymentsTabs } from './_components/AdminPaymentsTabs';
import { listActorUnitIds } from '@/lib/units/actor-units';
import { getCommunityContact } from '@/lib/services/community-contact-service';
import { CreditCard } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Owner Payment Portal — view balance, upcoming assessments, make payments.
 *
 * Route: /communities/[id]/payments
 * Auth: unit owners + management tier (`finances:read`). Tenants are
 *       redirected: the RBAC cell excludes them, the APIs behind the portal
 *       403 them, and there is no tenant rent pay (help `pay-dues.mdx`).
 * Owners see their own unit(s); management sees the admin tabs.
 */
export default async function PaymentsPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const communityId = Number(id);

  if (!Number.isFinite(communityId) || communityId <= 0) {
    return (
      <PageLayout template="focus" header={<PageHeader title="Payments" icon={<CreditCard />} />}>
        <Section>
          <p className="p-4 text-sm text-status-danger">Invalid community ID</p>
        </Section>
      </PageLayout>
    );
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(communityId, userId);

  const typeFeatures = getFeaturesForCommunity(membership.communityType);
  if (!typeFeatures.hasFinance) {
    redirect('/dashboard?reason=feature-not-available');
  }

  if (
    !checkPermissionV2(membership.role, membership.communityType, 'finances', 'read', {
      isUnitOwner: membership.isUnitOwner,
    })
  ) {
    redirect('/dashboard?reason=insufficient-permissions');
  }

  const resolved = await searchParams;
  const rawUnitId = typeof resolved['unitId'] === 'string' ? resolved['unitId'] : undefined;
  const parsedUnitId = rawUnitId ? Number(rawUnitId) : undefined;
  const queryUnitId = parsedUnitId !== undefined && Number.isFinite(parsedUnitId) && parsedUnitId > 0
    ? parsedUnitId
    : undefined;

  const isResidentRole = membership.role === 'resident';
  if (!isResidentRole) {
    return (
      <FeatureGate feature="hasFinance" communityId={communityId}>
        <AdminPaymentsTabs
          communityId={communityId}
          communityType={membership.communityType}
          userId={userId}
          userRole={membership.role}
          timeZone={membership.timezone}
        />
      </FeatureGate>
    );
  }

  // Resident path — resolve the actor's visible unit(s) and decide whether to
  // auto-select a single unit, require explicit selection, or pass through.
  let unitId = queryUnitId;
  let actorUnits: Array<{ id: number; label: string }> = [];
  let requiresExplicitUnitSelection = false;

  const scoped = createScopedClient(communityId);
  /*
   * Independent reads, run together. The contact is only read when the
   * guidance banner can actually render: `PaymentPortal` shows it solely for a
   * resident who owes money in a payments-disabled community, so fetching it
   * for the enabled case would be a query whose result is discarded.
   */
  const [actorUnitIds, unitRows, managementContact] = await Promise.all([
    listActorUnitIds(scoped, userId),
    scoped.query(units),
    membership.assessmentPaymentsEnabled ? null : getCommunityContact(communityId),
  ]);
  const visibleUnitIdSet = new Set(actorUnitIds);

  actorUnits = (unitRows as Array<{ id: number; unitNumber: string }>)
    .filter((unit) => visibleUnitIdSet.has(unit.id))
    .map((unit) => ({ id: unit.id, label: `Unit ${unit.unitNumber}` }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (actorUnits.length === 1) {
    unitId = actorUnits[0]?.id;
  } else if (actorUnits.length > 1) {
    const hasValidSelection = unitId !== undefined && visibleUnitIdSet.has(unitId);
    requiresExplicitUnitSelection = !hasValidSelection;
    if (!hasValidSelection) {
      unitId = undefined;
    }
  }

  return (
    <FeatureGate feature="hasFinance" communityId={communityId}>
      <PaymentsResidentPage
        communityId={communityId}
        userRole={membership.role}
        mode="unit"
        unitId={unitId}
        actorUnits={actorUnits}
        requiresExplicitUnitSelection={requiresExplicitUnitSelection}
        paymentsEnabled={membership.assessmentPaymentsEnabled}
        managementContact={managementContact}
      />
    </FeatureGate>
  );
}
