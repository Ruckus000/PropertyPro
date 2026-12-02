/**
 * Route-level helpers for e-sign API endpoints.
 *
 * Mirrors the pattern used by violations (requireViolationsEnabled, etc.)
 */
import { getFeaturesForCommunity } from '@propertypro/shared';
import type { CommunityMembership } from '@/lib/api/community-membership';
import { AppError, ForbiddenError } from '@/lib/api/errors';
import { requirePermission } from '@/lib/db/access-control';
import { requirePlanFeature } from '@/lib/middleware/plan-guard';
import { requireActiveSubscriptionForMutation } from '@/lib/middleware/subscription-guard';

export function requireEsignEnabled(membership: CommunityMembership): void {
  const features = getFeaturesForCommunity(membership.communityType);
  if (!features.hasEsign) {
    throw new ForbiddenError('E-Sign is not enabled for this community type');
  }
}

export async function requireEsignReadPermission(membership: CommunityMembership): Promise<void> {
  requireEsignEnabled(membership);
  await requirePlanFeature(membership.communityId, 'hasEsign');
  requirePermission(membership, 'esign', 'read');
}

/**
 * Management-facing reads — the E-Sign screen, the submission detail, the signed
 * document, the template library.
 *
 * `esign:read` is NOT an admin gate. The RBAC matrix grants it to owner and tenant
 * so a resident can see what awaits their own signature, and six admin-facing read
 * routes used it as though it meant management. That handed every resident each
 * signer's `slug` — with the submission's `externalId`, a complete credential for
 * the public, session-less signing page, which authorizes on possession alone —
 * plus presigned URLs for any signed PDF and the whole template library.
 *
 * So these routes require what their own pages already require: `isAdminRole`
 * resolves to the `manager` matrix row, and so does `esign:write`.
 *
 * The two routes that genuinely serve residents — `my-pending`, which is
 * actor-scoped, and `consent`, which is the caller's own record — keep
 * `requireEsignReadPermission`.
 */
export async function requireEsignManagementRead(
  membership: CommunityMembership,
): Promise<void> {
  requireEsignEnabled(membership);
  await requirePlanFeature(membership.communityId, 'hasEsign');
  requirePermission(membership, 'esign', 'write');
}

export async function requireEsignWritePermission(membership: CommunityMembership): Promise<void> {
  requireEsignEnabled(membership);
  await requirePlanFeature(membership.communityId, 'hasEsign');
  requirePermission(membership, 'esign', 'write');
}

/**
 * Reading, downloading, canceling and finishing a request that already exists.
 * Type and permission only: a community that has lost E-Sign (plan or lapsed
 * subscription) must still be able to see and close what it already sent.
 */
export async function requireEsignRecordRead(membership: CommunityMembership): Promise<void> {
  requireEsignEnabled(membership);
  requirePermission(membership, 'esign', 'write');
}

/**
 * Starting something new: sending a request, a reminder, a correction, a
 * template. Needs the permission, a plan that includes E-Sign, and a
 * subscription that allows changes.
 */
export async function requireEsignSend(
  communityId: number,
  membership: CommunityMembership,
): Promise<void> {
  requireEsignEnabled(membership);
  requirePermission(membership, 'esign', 'write');
  await requirePlanFeature(communityId, 'hasEsign');
  await requireActiveSubscriptionForMutation(communityId);
}

/** True when `requireEsignSend`'s plan and subscription checks would pass. Never throws for a refusal. */
export async function canSendEsign(communityId: number): Promise<boolean> {
  try {
    await requirePlanFeature(communityId, 'hasEsign');
    await requireActiveSubscriptionForMutation(communityId);
    return true;
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 403) return false;
    throw error;
  }
}
