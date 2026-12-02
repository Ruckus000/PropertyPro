/**
 * E-sign service: a signer's own copy of the signed document.
 *
 * A signer who signed can download the signed PDF from their own link for
 * `ESIGN_COPY_LINK_DAYS` days after the request completed. Nobody else, and no
 * other state of the request, gets it.
 */
import { createPresignedDownloadUrl, createScopedClient, esignEvents } from '@propertypro/db';
import { and, eq, gte } from '@propertypro/db/filters';
import { ESIGN_COPY_LINK_DAYS } from '@propertypro/shared';
import { formatErrorForLog } from '@propertypro/shared/observability';
import { AppError, UnprocessableEntityError } from '@/lib/api/errors';
import { getSignerContext } from './signing';
import { clipUserAgent } from './text';
import { logFailure } from './log';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long the presigned link itself lives: long enough to start the download. */
const DOWNLOAD_LINK_SECONDS = 300;

/** A signer who asks again within this long is one download, not a new line in the history. */
const SAME_DOWNLOAD_WINDOW_MS = 5 * 60_000;

/** What the signer sees when the link or its record could not be made; the same for both. */
const COPY_UNAVAILABLE_MESSAGE = 'We could not prepare your download. Try again in a moment.';

type SignerContext = Awaited<ReturnType<typeof getSignerContext>>;

export interface SignedCopyInfo {
  state: 'none' | 'pending' | 'available' | 'expired';
  /** ISO time the copy stops being available, once the request has completed. */
  until: string | null;
  /** This signer was emailed the completion notice. */
  emailed: boolean;
  /** The app emails signers on this request. */
  willEmail: boolean;
}

/**
 * Where this signer stands with their copy. The instant the window closes is
 * `completedAt + 30 days` exactly: before it is available, at or after it is
 * expired.
 */
export function signedCopyState(
  context: Pick<SignerContext, 'signer' | 'submission' | 'unsignedCount'>,
  now: Date = new Date(),
): Pick<SignedCopyInfo, 'state' | 'until'> {
  const { signer, submission } = context;
  if (signer.status !== 'completed') return { state: 'none', until: null };

  const status = submission.effectiveStatus ?? submission.status;
  if (status === 'declined' || status === 'cancelled') return { state: 'none', until: null };
  if (status === 'expired') {
    // Past its expiry but never closed, with every signer done: the signatures
    // are all in and only the finishing is outstanding, so the copy is coming.
    const finishedOnlyAwaitsCopy = submission.status === 'pending' && context.unsignedCount === 0;
    return finishedOnlyAwaitsCopy ? { state: 'pending', until: null } : { state: 'none', until: null };
  }
  if (status !== 'completed' || !submission.completedAt || !submission.signedDocumentPath) {
    return { state: 'pending', until: null };
  }

  const until = new Date(new Date(submission.completedAt).getTime() + ESIGN_COPY_LINK_DAYS * DAY_MS);
  return { state: now.getTime() < until.getTime() ? 'available' : 'expired', until: until.toISOString() };
}

/** The signing page's `copy` block. */
export async function getSignedCopyInfo(context: SignerContext): Promise<SignedCopyInfo> {
  const { state, until } = signedCopyState(context);
  const willEmail = context.submission.sendEmail === true;
  if (state === 'none') return { state, until, emailed: false, willEmail };

  let emailed = false;
  try {
    const rows = (await createScopedClient(context.signer.communityId).selectFrom(
      esignEvents,
      {},
      and(
        eq(esignEvents.signerId, context.signer.id),
        eq(esignEvents.eventType, 'notice_sent'),
      ),
    )) as Array<{ eventData: { kind?: string } | null }>;
    emailed = rows.some((row) => row.eventData?.kind === 'completed');
  } catch (error) {
    // Say nothing rather than claim an email that may not have gone.
    console.error('[esign-service] could not read the notice history', { error: formatErrorForLog(error) });
  }
  return { state, until, emailed, willEmail };
}

/** The sentence a signer sees when their link cannot give them the copy. */
function refusal(context: Pick<SignerContext, 'signer' | 'submission' | 'unsignedCount'>): string | null {
  const { signer, submission } = context;
  if (signer.status !== 'completed') {
    return 'Only a person who has signed can download the signed copy.';
  }
  const { state } = signedCopyState(context);
  if (state === 'pending') {
    return 'The signed copy is not ready yet. It is available once everyone has signed and the document is finalized.';
  }
  if (state === 'expired') {
    return `This link no longer downloads the signed copy. It worked for ${ESIGN_COPY_LINK_DAYS} days after the request was completed. Ask the sender for a copy.`;
  }
  if (state === 'none') {
    const status = submission.effectiveStatus ?? submission.status;
    if (status === 'declined') return 'This request was declined, so there is no signed copy.';
    if (status === 'cancelled') return 'This request was canceled, so there is no signed copy.';
    return 'This request expired before everyone signed, so there is no signed copy.';
  }
  return null;
}

/**
 * Storage answers `download` with an attachment, so the browser saves the file.
 * Shown inline instead, a signer could close the tab believing they kept a copy
 * of a page whose link dies in minutes.
 */
function asAttachment(signedUrl: string, path: string): string {
  const url = new URL(signedUrl);
  url.searchParams.set('download', path.split('/').pop() ?? 'signed.pdf');
  return url.toString();
}

/**
 * A short-lived link to the signed PDF for the signer who owns this link. The
 * link is made first, then the download is recorded, and nothing is handed
 * over if either fails: a copy never leaves without a trace. A signer who asks
 * again within five minutes is the same download and adds no second record.
 */
export async function createSignedCopyLink(
  slug: string,
  submissionExternalId: string,
  meta: { ipAddress: string; userAgent: string },
  accessToken?: string | null,
): Promise<{ downloadUrl: string }> {
  const context = await getSignerContext(slug, submissionExternalId, {
    accessToken,
    inactiveMessage: 'This association is no longer active, so the signed copy cannot be downloaded from this link.',
  });
  const reason = refusal(context);
  if (reason) throw new UnprocessableEntityError(reason);
  if (context.locked) {
    throw new AppError('Enter the code we email you to download your copy.', 403, 'ESIGN_CODE_REQUIRED');
  }

  const path = context.submission.signedDocumentPath as string;
  const { communityId, submissionId, id: signerId } = context.signer;
  let downloadUrl: string;
  try {
    downloadUrl = asAttachment(
      await createPresignedDownloadUrl('documents', path, DOWNLOAD_LINK_SECONDS),
      path,
    );
  } catch (error) {
    logFailure('[esign-service] could not make a signed copy link', error);
    throw new AppError(COPY_UNAVAILABLE_MESSAGE, 503, 'ESIGN_COPY_UNAVAILABLE');
  }

  try {
    const scoped = createScopedClient(communityId);
    const recent = (await scoped.selectFrom(
      esignEvents,
      {},
      and(
        eq(esignEvents.signerId, signerId),
        eq(esignEvents.eventType, 'signed_copy_downloaded'),
        gte(esignEvents.createdAt, new Date(Date.now() - SAME_DOWNLOAD_WINDOW_MS)),
      ),
    )) as unknown[];
    if (recent.length === 0) {
      await scoped.insert(esignEvents, {
        communityId,
        submissionId,
        signerId,
        eventType: 'signed_copy_downloaded',
        eventData: {},
        ipAddress: meta.ipAddress,
        userAgent: clipUserAgent(meta.userAgent),
      });
    }
  } catch (error) {
    logFailure('[esign-service] could not record a signed copy download', error);
    throw new AppError(COPY_UNAVAILABLE_MESSAGE, 503, 'ESIGN_COPY_UNAVAILABLE');
  }

  return { downloadUrl };
}
