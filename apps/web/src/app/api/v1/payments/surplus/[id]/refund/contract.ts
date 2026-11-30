/**
 * Route contract for `POST /api/v1/payments/surplus/[id]/refund`: refund one
 * surplus payment in full, or check on a refund already asked for. The caller says
 * which: a check never sends money, whatever it finds.
 */
import { defineRoute, z } from '@propertypro/api-contract';
import { surplusPaymentSchema } from '../../contract';

export const refundSurplusPaymentContract = defineRoute({
  method: 'POST',
  path: '/api/v1/payments/surplus/[id]/refund',
  request: {
    params: z.object({ id: z.coerce.number().int().positive() }),
    body: z.object({
      communityId: z.number().int().positive(),
      action: z.enum(['refund', 'check']),
    }),
  },
  response: surplusPaymentSchema,
  permission: { resource: 'finances', action: 'write' },
  tenantScope: { in: 'body' },
});
