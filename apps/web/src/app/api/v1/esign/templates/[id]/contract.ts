/**
 * Route contracts for `GET`, `PATCH`, `DELETE /api/v1/esign/templates/[id]`.
 *
 * Plan A1 drain #132. Template detail, update, archive.
 *
 * GET: parseCommunityIdFromQuery after auth (finance reconciliation helper).
 * PATCH/DELETE: parseCommunityIdFromBody / parseCommunityIdFromQuery + plan gate.
 * PATCH also replaces the PDF and type, clears a description with `null`, and
 * restores an archived template with `status: 'active'`.
 */
import { defineRoute, z } from '@propertypro/api-contract';
import { ESIGN_TEMPLATE_TYPES } from '@propertypro/shared';
import { esignFieldsSchemaShape } from '@/lib/esign/fields-schema';

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const communityQuerySchema = z.object({
  communityId: z.coerce.number().int().positive(),
});

const updateTemplateBodySchema = z.object({
  communityId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  templateType: z.enum(ESIGN_TEMPLATE_TYPES).optional(),
  /** A replacement PDF, already uploaded through the presigned route. */
  sourceDocumentPath: z.string().trim().min(1).optional(),
  fieldsSchema: esignFieldsSchemaShape.optional(),
  /** `active` restores an archived template. */
  status: z.literal('active').optional(),
});

export const esignTemplateGetContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/templates/[id]',
  request: {
    params: paramsSchema,
    query: communityQuerySchema,
  },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'read' },
});

export const esignTemplatePatchContract = defineRoute({
  method: 'PATCH',
  path: '/api/v1/esign/templates/[id]',
  request: {
    params: paramsSchema,
    body: updateTemplateBodySchema,
  },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'write' },
});

export const esignTemplateDeleteContract = defineRoute({
  method: 'DELETE',
  path: '/api/v1/esign/templates/[id]',
  request: {
    params: paramsSchema,
    query: communityQuerySchema,
  },
  response: z.object({ success: z.literal(true) }),
  permission: { resource: 'esign', action: 'write' },
});
