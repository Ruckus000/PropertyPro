/**
 * GET /api/v1/compliance/next-deadline?communityId=N
 *
 * The top bar's "Next deadline". Read-only and deliberately separate from
 * `GET /api/v1/compliance`, which completes an onboarding step as a side
 * effect. See `./contract.ts`.
 */
import { getFeaturesForCommunity, hasBoardDesignation, isAdminRole } from '@propertypro/shared';
import { withErrorHandler } from '@/lib/api/error-handler';
import { ForbiddenError } from '@/lib/api/errors';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { runRoute } from '@/lib/api/run-route';
import { requirePermission } from '@/lib/db/access-control';
import { loadNextDeadline } from '@/lib/compliance/load-next-deadline';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { resolveTimezone } from '@/lib/utils/timezone';
import { nextDeadlineContract } from './contract';

export const GET = withErrorHandler(
  runRoute(nextDeadlineContract, async ({ communityId }) => {
    const userId = await requireAuthenticatedUserId();
    const membership = await requireCommunityMembership(communityId, userId);
    if (!getFeaturesForCommunity(membership.communityType).hasCompliance) {
      throw new ForbiddenError('Compliance features are only available for condo/HOA communities');
    }
    requirePermission(membership, 'compliance', 'read');
    // Managers, and unit owners who hold a board seat. This matches the
    // dashboard's checklist audience only through the RBAC matrix (tenants lack
    // compliance:read); the route is deliberately the narrower one, per the
    // design: a board seat held by a non-owner does not qualify.
    if (!isAdminRole(membership.role) && !(membership.isUnitOwner && hasBoardDesignation(membership.designation))) {
      throw new ForbiddenError('Only managers and board members can see the next deadline');
    }
    // Lapsed communities lose admin reads.
    await requireEntitledForAdminRead(communityId, membership);

    const result = await loadNextDeadline({
      communityId,
      communityType: membership.communityType,
      timeZone: resolveTimezone(membership.timezone),
      now: new Date(),
    });

    return {
      applies: result.applies,
      state: result.state,
      more: result.more,
      item:
        result.item === null
          ? null
          : {
              // Named, not spread: a field the loader grows never reaches the wire.
              kind: result.item.kind,
              id: result.item.id,
              title: result.item.title,
              state: result.item.state,
              dueAt: result.item.dueAt,
              href:
                result.item.kind === 'record'
                  ? `/communities/${communityId}/compliance`
                  : `/meetings/${result.item.id}?communityId=${communityId}`,
            },
    };
  }),
);
