/**
 * GET /api/v1/esign/my-pending — list pending e-sign requests for the
 * authenticated user.
 *
 * Query: { communityId }. No body.
 *
 * Auth chain: requireAuthenticatedUserId → resolveEffectiveCommunityId
 * (via parseCommunityIdFromQuery) → requireCommunityMembership →
 * requireEsignReadPermission → listMyPendingForActor.
 *
 * Response modeling: loose z.array(z.unknown()) — the service returns esign
 * submission rows whose internal shape (envelope/payload metadata, Date
 * fields like `createdAt`/`updatedAt`) may evolve. The runner's safeParse
 * runs BEFORE NextResponse.json serializes, so Date
 * values would fail z.string() schemas. The dashboard's "Documents to Sign"
 * card reads the same service directly; this route serves the same list.
 * A query `communityId` that disagrees with the x-community-id header is a 404.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignMyPendingContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/my-pending',
  request: {
    query: z.object({ communityId: z.coerce.number().int().positive() }),
  },
  response: z.array(z.unknown()),
  permission: { resource: 'esign', action: 'read' },
});
