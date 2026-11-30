/**
 * Route contracts for `GET` and `POST /api/v1/esign/templates`.
 *
 * Plan A1 drain #124. List + create e-sign templates.
 *
 * GET auth surface:
 *   requireAuthenticatedUserId
 *     → resolveEffectiveCommunityId(req, query.communityId)
 *     → requireCommunityMembership
 *     → requireEsignReadPermission (async)
 *     → manual `status` / `type` enum parse in handler (NOT in Zod — invalid
 *       values must throw `ValidationError` with #232 field message shape)
 *
 * POST auth surface:
 *   body validated by contract
 *     → parseCommunityIdFromBody
 *     → assertNotDemoGrace
 *     → requireCommunityMembership
 *     → requireEsignWritePermission (async)
 *     → requirePlanFeature(communityId, 'hasEsign')
 *
 * Response: loose `z.unknown()` — template rows may carry `Date` fields.
 *
 * `permission` metadata is illustrative; effective gates are esign helpers.
 */
import { defineRoute, z } from '@propertypro/api-contract';
import { ESIGN_TEMPLATE_TYPES } from '@propertypro/shared';
import { esignFieldsSchemaShape } from '@/lib/esign/fields-schema';

const createTemplateBodySchema = z.object({
  communityId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  templateType: z.enum(ESIGN_TEMPLATE_TYPES),
  sourceDocumentPath: z.string().trim().min(1),
  fieldsSchema: esignFieldsSchemaShape,
});

export const esignTemplatesListContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/templates',
  request: {
    query: z.object({
      communityId: z.coerce.number().int().positive(),
    }),
  },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'read' },
});

export const esignTemplatesCreateContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/templates',
  request: {
    body: createTemplateBodySchema,
  },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'write' },
});
