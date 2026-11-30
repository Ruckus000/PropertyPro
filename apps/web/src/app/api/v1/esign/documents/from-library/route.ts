/**
 * Import a Documents-library file into the e-sign source prefix.
 *
 * See `./contract.ts` for the auth chain and why a copy is required rather
 * than binding the library path directly.
 */
import crypto from 'node:crypto';
import { runRoute } from '@propertypro/api-contract';
import {
  createPresignedDownloadUrl,
  deleteStorageObject,
  getDocumentWithAccessCheck,
  logAuditEvent,
} from '@propertypro/db';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { NotFoundError, ValidationError } from '@/lib/api/errors';
import { parseCommunityIdFromBody } from '@/lib/finance/request';
import { requireEsignWritePermission } from '@/lib/esign/esign-route-helpers';
import { requirePlanFeature } from '@/lib/middleware/plan-guard';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { copyStorageObject } from '@/lib/site-assets/copy-object';
import { inspectStoredPdf } from '@/lib/services/esign/send-checks';
import { sanitizeFilename } from '@/lib/utils/sanitize-filename';
import { esignDocumentFromLibraryContract } from './contract';

export const POST = withErrorHandler(
  runRoute(esignDocumentFromLibraryContract, async ({ body, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromBody(req, body.communityId);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignWritePermission(membership);
    await requirePlanFeature(communityId, 'hasEsign');

    // A caller may only copy a document they can already open. This is the
    // same gate the download route applies, and it is what keeps the
    // audience rules on a library document (board-only, owners-only) from
    // being walked around by sending the file for signature instead.
    const document = await getDocumentWithAccessCheck(
      {
        communityId,
        role: membership.role,
        communityType: membership.communityType,
        isUnitOwner: membership.isUnitOwner,
        tenantsCanViewInspectionReports: membership.tenantsCanViewInspectionReports,
      },
      body.documentId,
    );

    if (!document) {
      throw new NotFoundError('Document not found');
    }
    // A manager can read drafts, but a draft is not a record yet: sending it for
    // signature would put an unposted document in front of signers.
    if (document['postedAt'] === null) {
      throw new ValidationError('Post this document before sending it for signature.');
    }

    const fileName = (document['fileName'] as string | undefined) ?? 'document.pdf';
    const filePath = document['filePath'] as string | undefined;

    if (!filePath) {
      throw new NotFoundError('Document has no stored file');
    }

    // Same shape the presign route mints, so both step-1 paths produce a path
    // `assertCommunityOwnedStoragePath` accepts.
    const sourceDocumentPath =
      `communities/${communityId}/esign-templates/` +
      `${crypto.randomUUID()}-${sanitizeFilename(fileName)}`;

    await copyStorageObject('documents', filePath, sourceDocumentPath);

    // The library accepts more than PDFs, and everything downstream — field
    // placement, flattening, the signed output — assumes one. Check the copy
    // rather than a stored MIME type: one read confirms it is a PDF and that
    // the signing flow can finish it (a protected or damaged one can be copied
    // but never signed). A copy that fails either is deleted, so a rejected
    // import leaves nothing behind.
    try {
      await inspectStoredPdf('documents', sourceDocumentPath, { deleteIfNotPdf: true });
    } catch (err) {
      await deleteStorageObject('documents', sourceDocumentPath).catch(() => undefined);
      throw err;
    }

    // The step that picked this document shows it straight away, so it needs a
    // way to fetch the copy that does not wait on a template existing.
    const pdfUrl = await createPresignedDownloadUrl('documents', sourceDocumentPath);

    await logAuditEvent({
      userId: actorUserId,
      action: 'esign_source_document_imported',
      resourceType: 'document',
      resourceId: String(body.documentId),
      communityId,
      metadata: {
        fileName,
        sourceDocumentPath,
        requestId: req.headers.get('x-request-id'),
      },
    });

    // The library lists documents by title, so that is the name the author
    // recognises; the file name is only a fallback.
    const title = typeof document['title'] === 'string' ? document['title'].trim() : '';
    return { sourceDocumentPath, name: title || fileName, pdfUrl };
  }),
);
