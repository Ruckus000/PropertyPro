/**
 * Route contract for `PATCH /api/v1/esign/submissions/[id]/signers/[signerId]`.
 *
 * Fixes a signer's name or email while the request is open and they have not
 * signed. A new email makes a new link and starts their code over. `emailed` is
 * whether the new invitation went out; null when none was due.
 *
 * `communityId` is in the body and cross-checked against the middleware header.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignerCorrectContract = defineRoute({
  method: 'PATCH',
  path: '/api/v1/esign/submissions/[id]/signers/[signerId]',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
      signerId: z.coerce.number().int().positive(),
    }),
    body: z
      .object({
        communityId: z.number().int().positive(),
        name: z.string().max(400).optional(),
        email: z.string().max(254).optional(),
      })
      .refine((body) => body.name !== undefined || body.email !== undefined, {
        message: 'Provide a name or an email',
        path: ['name'],
      }),
  },
  response: z.object({ success: z.literal(true), emailed: z.boolean().nullable() }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
