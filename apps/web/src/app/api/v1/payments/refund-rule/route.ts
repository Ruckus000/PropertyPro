/**
 * Automatic refund rule.
 *
 * GET   /api/v1/payments/refund-rule?communityId=N — managers
 * PATCH /api/v1/payments/refund-rule               — the root manager only:
 *       it lets money leave the association's account with nobody looking.
 *       (Owner's decision, 2026-11-30.)
 */
import { logAuditEvent } from '@propertypro/db';
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { requireRootManager } from '@/lib/api/role-guard';
import {
  requireFinanceAdminWrite,
  requireFinanceEnabled,
  requireFinanceReadPermission,
  requireFinanceWritePermission,
} from '@/lib/finance/common';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { getAutoRefundDuplicates } from '@/lib/services/community-settings-service';
import { setAutomaticRefunds } from '@/lib/services/surplus-payment-service';
import { getRefundRuleContract, patchRefundRuleContract } from './contract';

export const GET = withErrorHandler(
  runRoute(getRefundRuleContract, async ({ communityId }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireFinanceEnabled(membership);
    requireFinanceReadPermission(membership);
    requireFinanceAdminWrite(membership);
    await requireEntitledForAdminRead(communityId, membership);
    return { autoRefundDuplicates: await getAutoRefundDuplicates(communityId) };
  }),
);

export const PATCH = withErrorHandler(
  runRoute(patchRefundRuleContract, async ({ body, req, communityId }) => {
    const actorUserId = await requireAuthenticatedUserId();
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireFinanceEnabled(membership);
    requireFinanceWritePermission(membership);
    requireRootManager(membership, 'Only the root manager can change the automatic refund rule.');

    const { autoRefundDuplicates } = body;
    const previous = await setAutomaticRefunds(communityId, autoRefundDuplicates);
    await logAuditEvent({
      userId: actorUserId,
      action: 'settings_changed',
      resourceType: 'community',
      resourceId: String(communityId),
      communityId,
      oldValues: { autoRefundDuplicates: previous },
      newValues: { autoRefundDuplicates },
      metadata: { requestId: req.headers.get('x-request-id') ?? null },
    });
    return { autoRefundDuplicates };
  }),
);
