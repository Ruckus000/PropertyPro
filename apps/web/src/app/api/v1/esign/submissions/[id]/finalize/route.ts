/**
 * E-Sign Submission Finalize API
 *
 * POST /api/v1/esign/submissions/[id]/finalize
 * Body (optional): { communityId? } — cross-checked against the middleware header
 *
 * Authorization, in order: requireAuthenticatedUserId → the runner's tenantScope
 * resolution of communityId → assertNotDemoGrace → requireCommunityMembership → requireEsignWritePermission
 * → requirePlanFeature(communityId, 'hasEsign') → finalizeSubmission.
 *
 * Response: `{ data: { status } }` with the request's status after the attempt.
 */
import { runRoute } from '@/lib/api/run-route';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { requireEsignWritePermission } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { requirePlanFeature } from '@/lib/middleware/plan-guard';
import { finalizeSubmission } from '@/lib/services/esign-service';
import { esignSubmissionFinalizeContract } from './contract';

// Flattening a large PDF and uploading it can take a while.
export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = withErrorHandler(
  runRoute(esignSubmissionFinalizeContract, async ({ params, communityId, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignWritePermission(membership);
    await requirePlanFeature(communityId, 'hasEsign');

    const requestId = req.headers.get('x-request-id');
    return finalizeSubmission(communityId, params.id, { userId: actorUserId, requestId });
  }),
);
