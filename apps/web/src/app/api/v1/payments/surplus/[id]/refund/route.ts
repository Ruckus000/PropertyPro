/**
 * Refund one surplus payment.
 *
 * POST /api/v1/payments/surplus/[id]/refund  { communityId } — finance admins.
 *
 * No subscription gate and no payments-enabled gate, on purpose: residents can
 * pay while the community's own subscription is locked, and turning online
 * payments off must not strand money that has to go back.
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import {
  requireFinanceAdminWrite,
  requireFinanceEnabled,
  requireFinanceWritePermission,
} from '@/lib/finance/common';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { requestSurplusRefund } from '@/lib/services/surplus-payment-service';
import { refundSurplusPaymentContract } from './contract';

export const POST = withErrorHandler(
  runRoute(refundSurplusPaymentContract, async ({ params, req, communityId }) => {
    const actorUserId = await requireAuthenticatedUserId();
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireFinanceEnabled(membership);
    requireFinanceWritePermission(membership);
    requireFinanceAdminWrite(membership);

    return requestSurplusRefund(communityId, params.id, {
      actorUserId,
      requestId: req.headers.get('x-request-id'),
    });
  }),
);
