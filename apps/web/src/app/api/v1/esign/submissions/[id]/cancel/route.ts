/**
 * E-Sign Submission Cancel API
 *
 * POST /api/v1/esign/submissions/[id]/cancel
 * Body (optional): { communityId?, reason? }; query fallback: ?communityId=N
 *
 * A support session may not cancel: the reason it writes would reach signers
 * as the association's words. See `./contract.ts` for the auth chain.
 */
import { runRoute } from '@propertypro/api-contract';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { resolveEffectiveCommunityId } from '@/lib/api/tenant-context';
import { requireEsignRecordRead } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { cancelSubmission } from '@/lib/services/esign-service';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { esignSubmissionCancelContract } from './contract';

export const POST = withErrorHandler(
  runRoute(esignSubmissionCancelContract, async ({ params, query, body, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = resolveEffectiveCommunityId(
      req,
      body?.communityId ?? query.communityId ?? null,
    );
    await assertNotDemoGrace(communityId);
    refuseUnderSupportSession(req.headers);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    // No plan or subscription check: closing a request is always allowed.
    await requireEsignRecordRead(membership);

    const requestId = req.headers.get('x-request-id');
    await cancelSubmission(communityId, actorUserId, params.id, requestId, body?.reason);

    return { success: true as const };
  }),
);
