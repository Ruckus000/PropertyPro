import { isAdminRole, resolveLifecycleState } from '@propertypro/shared';
import { getEffectiveFeaturesForPage } from '@/lib/middleware/plan-guard';
import { hasAnyEsignRequest } from '@/lib/services/esign-service';
import type { CommunityMembership } from '@/lib/api/community-membership';

/**
 * How an admin reaches an E-Sign page.
 *
 * `full`  the plan includes E-Sign.
 * `read`  the plan lost E-Sign but requests are already out: the page opens so
 *         they can be viewed, downloaded, finished and canceled, and signers
 *         still sign them. Nothing new can be sent.
 * `gate`  everything else goes through `FeatureGate`, which shows the locked
 *         or lapsed screen. A lapsed subscription is always here: it locks
 *         admin reads altogether.
 */
export type EsignPlanAccess = 'full' | 'read' | 'gate';

export async function resolveEsignPlanAccess(
  membership: Pick<
    CommunityMembership,
    'communityType' | 'role' | 'subscriptionStatus' | 'subscriptionCanceledAt' | 'freeAccessExpiresAt'
  >,
  communityId: number,
): Promise<EsignPlanAccess> {
  const features = await getEffectiveFeaturesForPage(communityId, membership.communityType);
  if (features.hasEsign) return 'full';

  const lifecycle = resolveLifecycleState({
    subscriptionStatus: membership.subscriptionStatus,
    subscriptionCanceledAt: membership.subscriptionCanceledAt,
    freeAccessExpiresAt: membership.freeAccessExpiresAt,
  });
  if (lifecycle === 'lapsed' || !isAdminRole(membership.role)) return 'gate';

  return (await hasAnyEsignRequest(communityId)) ? 'read' : 'gate';
}
