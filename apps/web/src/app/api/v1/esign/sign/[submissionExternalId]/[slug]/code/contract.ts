/**
 * Contract for `POST /api/v1/esign/sign/[submissionExternalId]/[slug]/code`.
 *
 * Public token-authenticated (no session): the externalId + slug pair reaches
 * this, and the code emailed to the signer's own address is the second half of
 * the credential. Rate limiting is in middleware (`ESIGN_SIGN_PATH_PREFIX`, the
 * `esign-sign` tier); guessing is bounded per signer in `esign/access.ts`.
 *
 * The access token is set as an httpOnly cookie and is never in the body.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignCodeContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/sign/[submissionExternalId]/[slug]/code',
  request: {
    params: z.object({
      submissionExternalId: z.string().min(1),
      slug: z.string().min(1),
    }),
    body: z.discriminatedUnion('action', [
      z.object({ action: z.literal('send') }),
      z.object({ action: z.literal('enter'), code: z.string().max(40) }),
    ]),
  },
  response: z.object({ sentTo: z.string().nullable() }),
});
