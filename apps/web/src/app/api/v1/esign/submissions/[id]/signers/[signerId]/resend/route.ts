/**
 * POST /api/v1/esign/submissions/[id]/signers/[signerId]/resend
 * Body: { communityId }
 *
 * Auth chain: authenticated, not a support session, tenant, not demo grace,
 * membership, `requireEsignSend`.
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { resendInvitation } from '@/lib/services/esign-service';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { esignSignerResendContract } from './contract';

export const POST = withErrorHandler(
  runRoute(esignSignerResendContract, async ({ params, communityId, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    refuseUnderSupportSession(req.headers);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);

    await resendInvitation(communityId, actorUserId, params.id, params.signerId, req.headers.get('x-request-id'));
    return { success: true as const };
  }),
);
