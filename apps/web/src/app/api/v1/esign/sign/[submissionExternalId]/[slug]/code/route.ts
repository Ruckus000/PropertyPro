/**
 * The emailed code for a signing link.
 *
 * POST /api/v1/esign/sign/[submissionExternalId]/[slug]/code
 *   { action: 'send' }         emails a code to the signer's address
 *   { action: 'enter', code }  exchanges it for this browser's access cookie
 */
import { runRoute } from '@propertypro/api-contract';
import { resolveClientIp } from '@/lib/api/client-ip';
import { withErrorHandler } from '@/lib/api/error-handler';
import { UnprocessableEntityError } from '@/lib/api/errors';
import { refuseCrossOrigin, storeAccessToken } from '@/lib/esign/access-cookie';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import { enterSigningCode, requestSigningCode } from '@/lib/services/esign-service';
import { esignSignCodeContract } from './contract';

export const runtime = 'nodejs';

// route-gate: public — external signer; the externalId + slug pair reaches it, and only a code read from the signer's own mailbox opens anything (redeemCode)
export const POST = withErrorHandler(
  runRoute(esignSignCodeContract, async ({ params, body, req }) => {
    refuseUnderSupportSession(req.headers);
    refuseCrossOrigin(req);
    const meta = {
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') ?? 'unknown',
    };
    if (body.action === 'send') {
      return requestSigningCode(params.slug, params.submissionExternalId, meta);
    }

    // People paste codes with spaces, and some keyboards put a dash in them.
    const code = body.code.replace(/[\s-]/g, '');
    if (!/^\d{6}$/.test(code)) {
      throw new UnprocessableEntityError('The code is 6 digits. Check the email and try again.');
    }
    const access = await enterSigningCode(params.slug, params.submissionExternalId, code, meta);
    await storeAccessToken(access, req);
    return { sentTo: null };
  }),
);
