/**
 * POST /api/v1/esign/submissions/[id]/signers/[signerId]/link
 * Body: { communityId }
 *
 * Auth chain: authenticated, not a support session, tenant, not demo grace,
 * membership, `requireEsignSend`. The reveal is recorded before the link is returned.
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { revealLink } from '@/lib/services/esign-service';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { esignSignerLinkContract } from './contract';

export const POST = withErrorHandler(
  runRoute(esignSignerLinkContract, async ({ params, communityId, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    refuseUnderSupportSession(req.headers);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);

    return revealLink(communityId, actorUserId, params.id, params.signerId, req.headers.get('x-request-id'));
  }),
);
