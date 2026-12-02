/**
 * Route contracts for `/api/v1/esign/submissions/[id]`.
 *
 * GET: the request, its signers, its history (each event with who did it, when
 * a person did), the PDFs and `canManage`. A signer here never carries a
 * signing link or anything they signed. Auth-first: the contract has no
 * `communityId` query so a missing one does not 400 before authentication;
 * the handler reads it with `parseCommunityIdFromQuery`.
 *
 * PATCH: change what is asked of the signers, or when the request runs out.
 * At least one of `requireCode` and `expiresAt`; `expiresAt: null` clears it.
 *
 * Responses are loose where they carry `Date` values, which the runner would
 * refuse in a string schema before they are serialized.
 */
import { defineRoute, z } from '@propertypro/api-contract';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export const esignSubmissionDetailContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/submissions/[id]',
  request: { params: idParams },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'write' },
});

export const esignSubmissionUpdateContract = defineRoute({
  method: 'PATCH',
  path: '/api/v1/esign/submissions/[id]',
  request: {
    params: idParams,
    body: z
      .object({
        communityId: z.number().int().positive(),
        requireCode: z.boolean().optional(),
        expiresAt: z.string().datetime().nullable().optional(),
      })
      // One change at a time: each is its own transaction, and a refusal of the
      // second would leave the first done while the answer says nothing was.
      .refine((body) => (body.requireCode !== undefined) !== (body.expiresAt !== undefined), {
        message: 'Provide exactly one of requireCode or expiresAt',
        path: ['requireCode'],
      }),
  },
  response: z.object({ success: z.literal(true) }),
  permission: { resource: 'esign', action: 'write' },
});
