/**
 * E-Sign submission detail API.
 *
 * GET   /api/v1/esign/submissions/[id]   the request, signers, history, PDFs
 * PATCH /api/v1/esign/submissions/[id]   { communityId, requireCode?, expiresAt? }
 *
 * GET needs the permission only: a community that lost E-Sign can still read
 * what it sent. PATCH is a sender action and needs the plan and subscription.
 */
import { runRoute } from '@propertypro/api-contract';
import { createPresignedDownloadUrl } from '@propertypro/db';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { resolveEffectiveCommunityId } from '@/lib/api/tenant-context';
import { parseCommunityIdFromQuery } from '@/lib/finance/request';
import { canSendEsign, requireEsignRecordRead, requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { changeExpiry, getSubmissionDetail, setCodeRequired } from '@/lib/services/esign-service';
import { esignSubmissionDetailContract, esignSubmissionUpdateContract } from './contract';

async function presign(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    return await createPresignedDownloadUrl('documents', path);
  } catch {
    return null;
  }
}

export const GET = withErrorHandler(
  runRoute(esignSubmissionDetailContract, async ({ params, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromQuery(req);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignRecordRead(membership);
    // Lapsed communities lose admin reads (residents unaffected — guard short-circuits).
    await requireEntitledForAdminRead(communityId, membership);

    const { sourceDocumentPath, ...detail } = await getSubmissionDetail(communityId, params.id);
    const signedPath = detail.submission.signedDocumentPath;

    const [previewPdfUrl, sourcePdfUrl, downloadUrl, canManage] = await Promise.all([
      presign(signedPath ?? sourceDocumentPath),
      presign(sourceDocumentPath),
      presign(signedPath),
      canSendEsign(communityId),
    ]);
    return { ...detail, previewPdfUrl, sourcePdfUrl, downloadUrl, canManage };
  }),
);

export const PATCH = withErrorHandler(
  runRoute(esignSubmissionUpdateContract, async ({ params, body, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    refuseUnderSupportSession(req.headers);
    const communityId = resolveEffectiveCommunityId(req, body.communityId);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);

    const requestId = req.headers.get('x-request-id');
    if (body.requireCode !== undefined) {
      await setCodeRequired(communityId, actorUserId, params.id, body.requireCode, requestId);
    }
    if (body.expiresAt !== undefined) {
      await changeExpiry(
        communityId,
        actorUserId,
        params.id,
        body.expiresAt === null ? null : new Date(body.expiresAt),
        requestId,
      );
    }
    return { success: true as const };
  }),
);
