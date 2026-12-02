/**
 * PATCH /api/v1/esign/submissions/[id]/signers/[signerId]
 * Body: { communityId, name?, email? }
 *
 * Auth chain: authenticated, not a support session, tenant, not demo grace,
 * membership, `requireEsignSend` (permission, plan, subscription).
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { correctSigner } from '@/lib/services/esign-service';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { esignSignerCorrectContract } from './contract';

export const PATCH = withErrorHandler(
  runRoute(esignSignerCorrectContract, async ({ params, body, communityId, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    refuseUnderSupportSession(req.headers);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);

    const { emailed } = await correctSigner(
      communityId,
      actorUserId,
      params.id,
      params.signerId,
      { name: body.name, email: body.email },
      req.headers.get('x-request-id'),
    );
    return { success: true as const, emailed };
  }),
);
