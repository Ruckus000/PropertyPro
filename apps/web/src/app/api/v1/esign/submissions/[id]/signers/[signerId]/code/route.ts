/**
 * POST /api/v1/esign/submissions/[id]/signers/[signerId]/code
 * Body: { communityId, action: 'resend' | 'waive' | 'require', reason? }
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
import { resendCode, waiveCode } from '@/lib/services/esign-service';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { esignSignerCodeContract } from './contract';

export const POST = withErrorHandler(
  runRoute(esignSignerCodeContract, async ({ params, body, communityId, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    refuseUnderSupportSession(req.headers);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);

    const requestId = req.headers.get('x-request-id');
    if (body.action === 'resend') {
      const { sentTo } = await resendCode(communityId, actorUserId, params.id, params.signerId, requestId);
      return { success: true as const, sentTo };
    }
    await waiveCode(
      communityId,
      actorUserId,
      params.id,
      params.signerId,
      body.action === 'waive',
      body.reason,
      requestId,
    );
    return { success: true as const, sentTo: null };
  }),
);
