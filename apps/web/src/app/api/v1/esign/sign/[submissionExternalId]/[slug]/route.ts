/**
 * Token-authenticated signing route.
 * External signers access this via a unique slug — no session auth required.
 *
 * Plan A1 drain #176 — migrated to `runRoute(contract, handler)`; see `./contract.ts`.
 */
import { runRoute } from '@propertypro/api-contract';
import { resolveClientIp } from '@/lib/api/client-ip';
import { withErrorHandler } from '@/lib/api/error-handler';
import { createPresignedDownloadUrl } from '@propertypro/db';
import { isStarterSourcePath } from '@/lib/services/esign-pdf-service';
import { readAccessToken, refuseCrossOrigin } from '@/lib/esign/access-cookie';
import { refuseUnderSupportSession } from '@/lib/support/support-scope';
import type { SubmitSignatureInput } from '@/lib/services/esign-service';
import {
  askedForPaper,
  getCancelReason,
  getCodeState,
  getSignerContext,
  maskEmail,
  signerContextCanAct,
  submitSignature,
  declineSigning,
  getSignedCopyInfo,
  isLongClosed,
  resolveRequestSender,
} from '@/lib/services/esign-service';
import { esignSignGetContract, esignSignPostContract } from './contract';

// Finalizing runs inside the last signer's submit, and flattening a large PDF
// can take a while.
export const runtime = 'nodejs';
export const maxDuration = 60;

// route-gate: public — external signer page; possession of submission externalId + signer slug is the credential (getSignerContext)
export const GET = withErrorHandler(
  runRoute(esignSignGetContract, async ({ params, req }) => {
    // Support acting as a member must not be recorded as that person opening
    // their document, and has no reason to read it here.
    refuseUnderSupportSession(req.headers);
    const signerContext = await getSignerContext(
      params.slug,
      params.submissionExternalId,
      {
        markOpened: {
          ipAddress: resolveClientIp(req),
          userAgent: req.headers.get('user-agent') ?? 'unknown',
        },
        accessToken: readAccessToken(req),
      },
    );
    const { locked } = signerContext;

    // The document and its fields go only to a signer who can act on them. A
    // finished, declined, cancelled or not-yet-their-turn link gets the status
    // alone, so a link in an old email is not a standing way to read the PDF.
    const canAct = signerContextCanAct(signerContext) && !locked;

    // Read the layout the request was SENT with, which `getSignerContext`
    // resolves from the submission's snapshot and falls back to the template
    // only for rows written before migration 0063. Reading the template live
    // here is what let a mid-flight template edit change this signer's
    // document.
    const signerFields = canAct
      ? (signerContext.fieldsSchema?.fields.filter(
          (f) => f.signerRole === signerContext.signer.role,
        ) ?? [])
      : [];

    let pdfUrl: string | null = null;
    if (canAct && signerContext.sourceDocumentPath) {
      try {
        pdfUrl = await createPresignedDownloadUrl(
          'documents',
          signerContext.sourceDocumentPath,
        );
      } catch {
        pdfUrl = null;
      }
    }

    // Who a reply reaches: the sender while they are still a manager here, else
    // the current root manager. A request that closed long ago names nobody, and
    // a page must still load when this cannot be read.
    const requestSender = isLongClosed(signerContext.submission)
      ? null
      : await resolveRequestSender(
          signerContext.signer.communityId,
          signerContext.submission.createdBy,
        ).catch(() => null);

    // Until the code is entered, the link's holder may be anyone: nothing that
    // says what the document is, who it was sent to or when anything happened.
    // The association and who to contact stay, because someone stuck on this
    // page has nowhere else to turn.
    const copy = await getSignedCopyInfo(signerContext);
    const documentName = locked ? 'this document' : signerContext.documentName;

    return {
      signer: {
        id: locked ? 0 : signerContext.signer.id,
        externalId: locked ? '' : signerContext.signer.externalId,
        email: locked ? maskEmail(signerContext.signer.email) : signerContext.signer.email,
        name: locked ? null : signerContext.signer.name,
        role: locked ? '' : signerContext.signer.role,
        status: signerContext.signer.status,
      },
      submission: {
        externalId: signerContext.submission.externalId,
        status: signerContext.submission.status,
        effectiveStatus: signerContext.submission.effectiveStatus,
        messageSubject: locked ? null : signerContext.submission.messageSubject,
        messageBody: locked ? null : signerContext.submission.messageBody,
        expiresAt: locked ? null : signerContext.submission.expiresAt,
      },
      template: {
        name: documentName,
        description: locked ? null : (signerContext.template?.description ?? null),
      },
      community: signerContext.community,
      sender: requestSender
        ? { name: requestSender.name, email: requestSender.email, isRequester: requestSender.isRequester }
        : null,
      documentName,
      pdfUrl,
      // Only beside the document itself: a link that cannot act learns nothing new.
      ...(canAct && signerContext.sourceDocumentPath
        ? { boxedForm: isStarterSourcePath(signerContext.sourceDocumentPath) }
        : {}),
      fields: signerFields,
      isWaiting: signerContext.isWaiting,
      waitingFor: locked ? null : signerContext.waitingFor,
      cancelReason: await getCancelReason(signerContext).catch(() => null),
      onPaper: await askedForPaper(signerContext).catch(() => false),
      access: getCodeState(signerContext),
      copy: locked
        ? { state: copy.state, until: null, emailed: false, willEmail: false }
        : copy,
    };
  }),
);

// route-gate: public — external signer submit; same externalId + slug credential, validated by getSignerContext
export const POST = withErrorHandler(
  runRoute(esignSignPostContract, async ({ params, body, req }) => {
    refuseUnderSupportSession(req.headers);
    refuseCrossOrigin(req);
    const accessToken = readAccessToken(req);
    const ipAddress = resolveClientIp(req);
    const userAgent = req.headers.get('user-agent') ?? 'unknown';

    if ('action' in body) {
      return declineSigning(
        params.slug,
        body.reason,
        params.submissionExternalId,
        { ipAddress, userAgent },
        accessToken,
        { onPaper: body.action === 'paper' },
      );
    }

    const submitBody = body as SubmitSignatureInput;

    return submitSignature(
      params.slug,
      {
        signedValues: submitBody.signedValues,
        consentGiven: submitBody.consentGiven,
        consentVersion: submitBody.consentVersion,
      },
      ipAddress,
      userAgent,
      params.submissionExternalId,
      accessToken,
    );
  }),
);
