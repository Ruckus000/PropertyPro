import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { UNKNOWN_SUBDOMAIN_REASON } from '@/lib/middleware/unknown-subdomain-reason';
import { listCommunitiesForUser } from '@/lib/api/user-communities';
import { getPageSupportScope, narrowToSupportScope } from '@/lib/support/support-scope';
import { CommunityPickerList } from '@/components/community-picker/community-picker-list';
import { resolveSafeReturnTo, applyCommunityIdToReturnTo } from '@/lib/utils/return-to';
import { buildCommunityUrl } from '@/lib/utils/community-url';
import { isCommunitySubdomainHost } from '@/lib/tenant/tenant-host';

export const metadata = {
  title: 'Choose a community | PropertyPro',
};

interface SelectCommunityPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Community picker page.
 *
 * Tenants belong to exactly one community and are always auto-redirected —
 * they never see the picker. Users with management roles (owner, board member,
 * CAM, PM, etc.) who belong to multiple communities see the picker grid.
 *
 * If the URL carries a `?returnTo=…` (set by middleware when redirecting an
 * authenticated user with no tenant context), the auto-redirect honors it
 * and the picker cards forward it. Unsafe values are silently dropped.
 *
 * On a community's own subdomain the host wins over `?communityId=`, so every
 * way out of this page (the auto-redirects and the cards) goes to the picked
 * community's subdomain. A relative hop there would reopen the host's
 * community — and for a non-member, the layout's no-membership redirect sends
 * them straight back here, forever. Elsewhere (apex, `www`, localhost,
 * `*.vercel.app` previews) navigation stays relative.
 */
export default async function SelectCommunityPage({ searchParams }: SelectCommunityPageProps) {
  const userId = await requireAuthenticatedUserId();
  const params = await searchParams;
  const onTenantHost = isCommunitySubdomainHost((await headers()).get('host'));
  const rawReturnTo = typeof params.returnTo === 'string' ? params.returnTo : null;
  const safeReturnTo = resolveSafeReturnTo(rawReturnTo);
  const rawReason = params.reason;
  const unknownSubdomain =
    typeof rawReason === 'string'
      ? rawReason === UNKNOWN_SUBDOMAIN_REASON
      : Array.isArray(rawReason) && rawReason.includes(UNKNOWN_SUBDOMAIN_REASON);

  // Under a support session only the consented community is offered (which
  // then auto-redirects below). This path is in TENANT_OPTIONAL_PATHS, so the
  // scope comes from x-support-community-id, not x-community-id.
  const communities = narrowToSupportScope(
    await listCommunitiesForUser(userId),
    await getPageSupportScope(),
    (c) => c.communityId,
  );

  const destinationFor = (community: { communityId: number; slug: string }): string => {
    const path = applyCommunityIdToReturnTo(safeReturnTo ?? '/dashboard', community.communityId);
    return onTenantHost ? buildCommunityUrl(community.slug, path) : path;
  };

  // Single community — auto-redirect regardless of role.
  if (communities.length === 1) {
    redirect(destinationFor(communities[0]!));
  }

  // Tenants belong to exactly one community. If a tenant somehow has
  // multiple memberships (data anomaly), route them to the first one
  // rather than showing the picker.
  const allTenant = communities.length > 0 && communities.every((c) => c.role === 'resident' && !c.isUnitOwner);
  if (allTenant) {
    redirect(destinationFor(communities[0]!));
  }

  return (
    <PageLayout
      template="focus"
      banner={
        unknownSubdomain ? (
          <AlertBanner
            status="warning"
            title="Community link not recognized"
            description="That web address does not match an active community. Pick a community below, or confirm the link your board or manager sent you."
          />
        ) : undefined
      }
      header={
        <PageHeader title="Choose a community" description="Pick the community you want to open." />
      }
    >
      {communities.length === 0 ? (
        /* A user reaches this branch with NO live community — either they have
           never been added to one, or every membership they had points at a
           soft-deleted community. Both look identical from here, and both used
           to dead-end: the old copy said "contact your manager" and offered
           nothing to click, which reads as a broken login. The join path is the
           one self-service route out, so it has to be an action, not advice.
           /account/join-community is in middleware's TENANT_OPTIONAL_PATHS so
           this button cannot land back on this page — on ANY host. Listing it
           in the missing-tenant bounce alone was not enough: a subdomain still
           stamped a tenant, and the authenticated layout bounced it right back. */
        <Section>
          <SectionFirstRun
            headingLevel={2}
            title="Let's get you connected"
            description="You are not a member of any community yet. Search for yours to request access, or ask your community manager or board to add you."
            action={
              <Button asChild>
                <Link href="/account/join-community">Join a community</Link>
              </Button>
            }
          />
        </Section>
      ) : (
        <CommunityPickerList
          communities={communities}
          returnTo={safeReturnTo}
          onTenantHost={onTenantHost}
        />
      )}
    </PageLayout>
  );
}
