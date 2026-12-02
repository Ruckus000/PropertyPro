/**
 * E-sign service: the code, from the signer's side of the link.
 *
 * Asking for a code and entering one are only possible where a code opens
 * something: a document this signer can sign now, or a signed copy they may
 * download. Anywhere else the link says what state the request is in and no
 * email is sent.
 */
import { UnprocessableEntityError } from '@/lib/api/errors';
import { type EsignSignerRecord } from './types';
import { describeCode, issueCode, needsCode, redeemCode, type CodeState } from './access';
import { getSignerContext, signerContextCanAct } from './signing';
import { signedCopyState } from './signed-copy';

type SignerContext = Awaited<ReturnType<typeof getSignerContext>>;

const NOTHING_TO_OPEN = 'There is nothing here that needs a code. Reload the page.';

/** A code entered in this browser would open the document or the signed copy. */
function codeOpensSomething(context: SignerContext): boolean {
  return signerContextCanAct(context) || signedCopyState(context).state === 'available';
}

/** The signing page's `access` block. */
export function getCodeState(context: SignerContext): CodeState {
  return describeCode(context.signer, context.locked && codeOpensSomething(context));
}

/** The address may be corrected, or the person let through, between the page's read and the row lock. */
function stillThisLink(slug: string, context: SignerContext) {
  return (fresh: EsignSignerRecord): void => {
    if (fresh.slug !== slug || !needsCode(context.submission, fresh)) {
      throw new UnprocessableEntityError(NOTHING_TO_OPEN);
    }
  };
}

async function loadForCode(slug: string, submissionExternalId: string): Promise<SignerContext> {
  const context = await getSignerContext(slug, submissionExternalId);
  if (!needsCode(context.submission, context.signer) || !codeOpensSomething(context)) {
    throw new UnprocessableEntityError(NOTHING_TO_OPEN);
  }
  return context;
}

export async function requestSigningCode(
  slug: string,
  submissionExternalId: string,
  meta: { ipAddress: string; userAgent: string },
): Promise<{ sentTo: string }> {
  const context = await loadForCode(slug, submissionExternalId);
  return issueCode(
    context.signer,
    { communityName: context.community.name, documentName: context.documentName },
    { kind: 'signer', ...meta },
    stillThisLink(slug, context),
  );
}

/** `externalId` and `slug` are the stored ones, for the cookie's path. */
export async function enterSigningCode(
  slug: string,
  submissionExternalId: string,
  code: string,
  meta: { ipAddress: string; userAgent: string },
): Promise<{ token: string; expiresAt: Date; externalId: string; slug: string }> {
  const context = await loadForCode(slug, submissionExternalId);
  const access = await redeemCode(context.signer, code, meta, stillThisLink(slug, context));
  return { ...access, externalId: context.submission.externalId, slug };
}
