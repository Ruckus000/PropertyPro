import { Section, SectionLinkRow } from '@propertypro/ui/components/shared/section';
import type { UserCommunityRow } from '@/lib/api/user-communities';
import { COMMUNITY_TYPE_DISPLAY_NAMES } from '@propertypro/shared';
import { applyCommunityIdToReturnTo } from '@/lib/utils/return-to';
import { buildCommunityUrl } from '@/lib/utils/community-url';

const ROLE_LABELS: Record<string, string> = {
  resident: 'Resident',
  property_manager: 'Property manager',
  root_manager: 'Root manager',
};

function getRoleLabel(community: UserCommunityRow): string {
  if (community.displayTitle) {
    return community.displayTitle;
  }
  if (community.role === 'resident') {
    return community.isUnitOwner ? 'Owner' : 'Tenant';
  }
  return ROLE_LABELS[community.role] ?? community.role;
}

interface CommunityPickerListProps {
  communities: UserCommunityRow[];
  /**
   * Path the user originally requested (set by middleware via `?returnTo=`).
   * When provided, picker rows land back on that path with the picked
   * community's `?communityId=` injected, instead of always going to
   * `/dashboard`. Already validated by `resolveSafeReturnTo`.
   */
  returnTo?: string | null;
  /**
   * The page is being served on a community's own subdomain
   * (`isCommunitySubdomainHost`). There the host wins over `?communityId=`, so
   * a relative link would reopen the host's community; rows link to the
   * picked community's subdomain instead. Apex, `www`, localhost and
   * `*.vercel.app` previews keep relative links.
   */
  onTenantHost?: boolean;
}

export function CommunityPickerList({
  communities,
  returnTo = null,
  onTenantHost = false,
}: CommunityPickerListProps) {
  const buildHref = (community: UserCommunityRow): string => {
    const path = returnTo
      ? applyCommunityIdToReturnTo(returnTo, community.communityId)
      : `/dashboard?communityId=${community.communityId}`;
    return onTenantHost ? buildCommunityUrl(community.slug, path) : path;
  };

  // Plain `<a>` rows (no `linkComponent`): on a tenant host the href is an absolute
  // URL to another subdomain, which a router link must not handle.
  return (
    <Section aria-label="Your communities">
      {communities.map((community) => (
        <SectionLinkRow
          key={community.communityId}
          href={buildHref(community)}
          title={community.communityName}
          description={[
            COMMUNITY_TYPE_DISPLAY_NAMES[community.communityType] ?? community.communityType,
            [community.city, community.state].filter(Boolean).join(', '),
            getRoleLabel(community),
          ]
            .filter(Boolean)
            .join(' · ')}
        />
      ))}
    </Section>
  );
}
