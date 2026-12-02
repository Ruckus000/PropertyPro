/**
 * Route contract for `POST /api/v1/esign/submissions/[id]/signers/[signerId]/resend`.
 *
 * Sends the invitation again, only when the latest one to this signer failed
 * or was never sent. A signer who was invited is reminded instead.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignerResendContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions/[id]/signers/[signerId]/resend',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
      signerId: z.coerce.number().int().positive(),
    }),
    body: z.object({ communityId: z.number().int().positive() }),
  },
  response: z.object({ success: z.literal(true) }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
