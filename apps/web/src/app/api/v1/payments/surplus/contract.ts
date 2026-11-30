/**
 * Route contract for `GET /api/v1/payments/surplus`: payments that paid for
 * nothing (the charge was already paid, or cancelled), newest first, with the
 * state of each refund. Stripe's own ids stay on the server.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const surplusPaymentSchema = z.object({
  id: z.number().int(),
  unitId: z.number().int(),
  unitLabel: z.string(),
  payerName: z.string().nullable(),
  dueDate: z.string().nullable(),
  amountCents: z.number().int(),
  refundedCents: z.number().int(),
  stripeFeeCents: z.number().int().nullable(),
  reason: z.enum(['duplicate', 'charge_cancelled']),
  status: z.enum(['open', 'pending', 'refunded', 'failed']),
  unconfirmed: z.boolean(),
  failureReason: z.string().nullable(),
  automatic: z.boolean(),
  takenBack: z.boolean(),
  paysForCharge: z.boolean(),
  createdAt: z.string(),
  requestedAt: z.string().nullable(),
});

export const listSurplusPaymentsContract = defineRoute({
  method: 'GET',
  path: '/api/v1/payments/surplus',
  request: {
    query: z.object({
      communityId: z.coerce.number().int().positive(),
      cursor: z.string().min(1).max(256).optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
  },
  response: surplusPaymentSchema,
  paginated: true,
  permission: { resource: 'finances', action: 'read' },
  tenantScope: { in: 'query' },
});
