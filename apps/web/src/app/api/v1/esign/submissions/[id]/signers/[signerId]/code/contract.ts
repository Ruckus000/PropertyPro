/**
 * Route contract for `POST /api/v1/esign/submissions/[id]/signers/[signerId]/code`.
 *
 * `resend` emails the signer a fresh code (and lifts a lockout), `waive` lets
 * them in without one (with an optional reason, kept in the history), `require`
 * takes a waiver back. `sentTo` is the masked address for `resend`, else null.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignerCodeContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions/[id]/signers/[signerId]/code',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
      signerId: z.coerce.number().int().positive(),
    }),
    body: z.object({
      communityId: z.number().int().positive(),
      action: z.enum(['resend', 'waive', 'require']),
      reason: z.string().max(1000).optional(),
    }),
  },
  response: z.object({ success: z.literal(true), sentTo: z.string().nullable() }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
