/**
 * Route contract for `POST /api/v1/esign/submissions/[id]/signers/[signerId]/link`.
 *
 * Returns the signer's signing link for the manager to copy. A POST because it
 * records that the link was revealed, before it answers. The link is a
 * credential, so it travels in no list or detail.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignerLinkContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions/[id]/signers/[signerId]/link',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
      signerId: z.coerce.number().int().positive(),
    }),
    body: z.object({ communityId: z.number().int().positive() }),
  },
  response: z.object({ url: z.string() }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
