/**
 * Surplus payments — payments that must be refunded.
 *
 * GET /api/v1/payments/surplus?communityId=N — managers only: a row names who paid.
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import {
  requireFinanceAdminWrite,
  requireFinanceEnabled,
  requireFinanceReadPermission,
} from '@/lib/finance/common';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { listSurplusPayments } from '@/lib/services/surplus-payment-service';
import { listSurplusPaymentsContract } from './contract';

export const GET = withErrorHandler(
  runRoute(listSurplusPaymentsContract, async ({ query, communityId }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireFinanceEnabled(membership);
    requireFinanceReadPermission(membership);
    requireFinanceAdminWrite(membership);
    await requireEntitledForAdminRead(communityId, membership);

    return listSurplusPayments(communityId, { cursor: query.cursor, pageSize: query.pageSize });
  }),
);
