/**
 * A signer's own link to the signed copy.
 *
 * POST /api/v1/esign/sign/[submissionExternalId]/[slug]/download
 *
 * Answers `{ data: { downloadUrl } }` only to a signer who signed, once the
 * request is complete, for 30 days after it completed. Anything else is a 422
 * with a sentence safe to show them.
 */
import { runRoute } from '@propertypro/api-contract';
import { resolveClientIp } from '@/lib/api/client-ip';
import { withErrorHandler } from '@/lib/api/error-handler';
import { readAccessToken, refuseCrossOrigin } from '@/lib/esign/access-cookie';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { createSignedCopyLink } from '@/lib/services/esign-service';
import { esignSignDownloadContract } from './contract';

export const runtime = 'nodejs';

// route-gate: public — external signer download; the externalId + slug pair is the credential, and the service refuses every signer who has not signed
export const POST = withErrorHandler(
  runRoute(esignSignDownloadContract, async ({ params, req }) => {
    refuseUnderSupportSession(req.headers);
    refuseCrossOrigin(req);
    return createSignedCopyLink(
      params.slug,
      params.submissionExternalId,
      {
        ipAddress: resolveClientIp(req),
        userAgent: req.headers.get('user-agent') ?? 'unknown',
      },
      readAccessToken(req),
    );
  }),
);
