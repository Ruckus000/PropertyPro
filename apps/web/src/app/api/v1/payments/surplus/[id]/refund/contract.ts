/**
 * Route contract for `POST /api/v1/payments/surplus/[id]/refund`: refund one
 * surplus payment in full, or check on a refund already asked for. Repeating it
 * never sends a second refund.
 */
import { defineRoute, z } from '@propertypro/api-contract';
import { surplusPaymentSchema } from '../../contract';

export const refundSurplusPaymentContract = defineRoute({
  method: 'POST',
  path: '/api/v1/payments/surplus/[id]/refund',
  request: {
    params: z.object({ id: z.coerce.number().int().positive() }),
    body: z.object({ communityId: z.number().int().positive() }),
  },
  response: surplusPaymentSchema,
  permission: { resource: 'finances', action: 'write' },
  tenantScope: { in: 'body' },
});
