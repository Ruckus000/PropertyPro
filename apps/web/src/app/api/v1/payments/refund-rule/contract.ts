/**
 * Route contracts for `GET` / `PATCH /api/v1/payments/refund-rule`.
 *
 * Whether a duplicate payment is refunded without anyone asking. Off by
 * default, and it only reaches duplicates recorded after it is turned on.
 * Stored in `communities.community_settings` (autoRefundDuplicatePayments).
 */
import { defineRoute, z } from '@propertypro/api-contract';

const ruleSchema = z.object({ autoRefundDuplicates: z.boolean() });

export const getRefundRuleContract = defineRoute({
  method: 'GET',
  path: '/api/v1/payments/refund-rule',
  request: { query: z.object({ communityId: z.coerce.number().int().positive() }) },
  response: ruleSchema,
  permission: { resource: 'finances', action: 'read' },
  tenantScope: { in: 'query' },
});

export const patchRefundRuleContract = defineRoute({
  method: 'PATCH',
  path: '/api/v1/payments/refund-rule',
  request: { body: ruleSchema.extend({ communityId: z.number().int().positive() }) },
  response: ruleSchema,
  permission: { resource: 'finances', action: 'write' },
  tenantScope: { in: 'body' },
});
