/**
 * Route contract for `POST /api/v1/esign/submissions/[id]/cancel`.
 *
 * Cancels a pending or expired request. `communityId` may come in the body or
 * the query (both optional; the handler takes the body's first), and a missing
 * or unparseable body counts as `{}`. `reason`, when given, is shown to the
 * signers whose turn had come and is put in their cancellation email.
 *
 * Auth: requireAuthenticatedUserId → resolveEffectiveCommunityId →
 * assertNotDemoGrace → refuseUnderSupportSession → requireCommunityMembership →
 * requireEsignRecordRead (type and permission, no plan or subscription, so a
 * community that lost E-Sign can still close what it sent) → cancelSubmission.
 *
 * Response: `{ data: { success: true } }`.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSubmissionCancelContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions/[id]/cancel',
  request: {
    params: z.object({
      id: z.coerce.number().int().positive(),
    }),
    query: z.object({
      communityId: z.coerce.number().int().positive().optional(),
    }),
    body: z
      .object({
        communityId: z.number().int().positive().optional(),
        /** Why, in the sender's words. Signers are shown it. */
        reason: z.string().max(1000).optional(),
      })
      .optional(),
  },
  response: z.object({ success: z.literal(true) }),
  permission: { resource: 'esign', action: 'write' },
});
