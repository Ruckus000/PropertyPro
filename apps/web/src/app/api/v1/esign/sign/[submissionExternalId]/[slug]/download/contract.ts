/**
 * Contract for `POST /api/v1/esign/sign/[submissionExternalId]/[slug]/download`.
 *
 * Public token-authenticated (no session): the externalId + slug pair is the
 * credential, and only the signer who owns the slug gets their copy. Rate
 * limiting is in middleware (`ESIGN_SIGN_PATH_PREFIX`, the `esign-sign` tier).
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignSignDownloadContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/sign/[submissionExternalId]/[slug]/download',
  request: {
    params: z.object({
      submissionExternalId: z.string().min(1),
      slug: z.string().min(1),
    }),
  },
  response: z.object({ downloadUrl: z.string() }),
});
