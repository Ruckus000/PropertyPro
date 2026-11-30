import { runRoute } from '@propertypro/api-contract';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { parseCommunityIdFromBody, parseCommunityIdFromQuery } from '@/lib/finance/request';
import {
  requireEsignManagementRead,
  requireEsignWritePermission,
} from '@/lib/esign/esign-route-helpers';
import { requirePlanFeature } from '@/lib/middleware/plan-guard';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import {
  archiveTemplate,
  getTemplate,
  updateTemplate,
} from '@/lib/services/esign-service';
import { assertCommunityOwnedStoragePath } from '@/lib/services/storage-validators';
import { assertFieldsOnPages, inspectStoredPdf } from '@/lib/services/esign/send-checks';
import {
  esignTemplateDeleteContract,
  esignTemplateGetContract,
  esignTemplatePatchContract,
} from './contract';

export const GET = withErrorHandler(
  runRoute(esignTemplateGetContract, async ({ params, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromQuery(req);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignManagementRead(membership);
    // Lapsed communities lose admin reads (residents unaffected — guard short-circuits).
    await requireEntitledForAdminRead(communityId, membership);

    return getTemplate(communityId, params.id);
  }),
);

export const PATCH = withErrorHandler(
  runRoute(esignTemplatePatchContract, async ({ params, body, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromBody(req, body.communityId);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignWritePermission(membership);
    await requirePlanFeature(communityId, 'hasEsign');

    if (body.sourceDocumentPath) {
      assertCommunityOwnedStoragePath(body.sourceDocumentPath, communityId, 'esign-templates');
    }

    // Whatever the saved template will be made of must still fit together: the
    // layout against the file it will sit on, whether either one is new.
    if (body.sourceDocumentPath || body.fieldsSchema) {
      const existing = await getTemplate(communityId, params.id);
      const path = body.sourceDocumentPath ?? existing.sourceDocumentPath;
      const schema = body.fieldsSchema ?? existing.fieldsSchema;
      if (path) {
        const { pageCount } = await inspectStoredPdf('documents', path, {
          deleteIfNotPdf: path === body.sourceDocumentPath,
        });
        if (schema) assertFieldsOnPages(schema, pageCount);
      }
    }

    const requestId = req.headers.get('x-request-id');
    return updateTemplate(
      communityId,
      actorUserId,
      params.id,
      {
        name: body.name,
        description: body.description,
        templateType: body.templateType,
        sourceDocumentPath: body.sourceDocumentPath,
        fieldsSchema: body.fieldsSchema,
        status: body.status,
      },
      requestId,
    );
  }),
);

export const DELETE = withErrorHandler(
  runRoute(esignTemplateDeleteContract, async ({ params, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromQuery(req);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignWritePermission(membership);
    await requirePlanFeature(communityId, 'hasEsign');

    const requestId = req.headers.get('x-request-id');
    await archiveTemplate(communityId, actorUserId, params.id, requestId);

    return { success: true as const };
  }),
);
