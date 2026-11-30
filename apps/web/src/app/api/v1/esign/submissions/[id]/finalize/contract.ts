/**
 * Route contract for `POST /api/v1/esign/submissions/[id]/finalize`.
 *
 * Re-runs finalization for a request signing left unfinished: one that failed,
 * one stuck in `processing` for over two minutes, or one whose signers have all
 * signed. `communityId` is optional in the body: the middleware's community
 * header is authoritative and the body value is only cross-checked against it.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSubmissionFinalizeContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions/[id]/finalize',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
    }),
    body: z
      .object({
        communityId: z.number().int().positive().optional(),
      })
      .optional(),
  },
  response: z.object({
    status: z.string(),
  }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
