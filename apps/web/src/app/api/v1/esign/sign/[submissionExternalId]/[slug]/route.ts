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
import type { SubmitSignatureInput } from '@/lib/services/esign-service';
import {
  getSignerContext,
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
    const signerContext = await getSignerContext(
      params.slug,
      params.submissionExternalId,
      {
        markOpened: {
          ipAddress: resolveClientIp(req),
          userAgent: req.headers.get('user-agent') ?? 'unknown',
        },
      },
    );

    // The document and its fields go only to a signer who can act on them. A
    // finished, declined, cancelled or not-yet-their-turn link gets the status
    // alone, so a link in an old email is not a standing way to read the PDF.
    const canAct = signerContextCanAct(signerContext);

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

    return {
      signer: {
        id: signerContext.signer.id,
        externalId: signerContext.signer.externalId,
        email: signerContext.signer.email,
        name: signerContext.signer.name,
        role: signerContext.signer.role,
        status: signerContext.signer.status,
      },
      submission: {
        externalId: signerContext.submission.externalId,
        status: signerContext.submission.status,
        effectiveStatus: signerContext.submission.effectiveStatus,
        messageSubject: signerContext.submission.messageSubject,
        messageBody: signerContext.submission.messageBody,
        expiresAt: signerContext.submission.expiresAt,
      },
      template: {
        name: signerContext.documentName,
        description: signerContext.template?.description ?? null,
      },
      community: signerContext.community,
      sender: requestSender
        ? { name: requestSender.name, email: requestSender.email, isRequester: requestSender.isRequester }
        : null,
      documentName: signerContext.documentName,
      pdfUrl,
      fields: signerFields,
      isWaiting: signerContext.isWaiting,
      waitingFor: signerContext.waitingFor,
      copy: await getSignedCopyInfo(signerContext),
    };
  }),
);

// route-gate: public — external signer submit; same externalId + slug credential, validated by getSignerContext
export const POST = withErrorHandler(
  runRoute(esignSignPostContract, async ({ params, body, req }) => {
    const ipAddress = resolveClientIp(req);
    const userAgent = req.headers.get('user-agent') ?? 'unknown';

    if ('action' in body && body.action === 'decline') {
      return declineSigning(
        params.slug,
        body.reason,
        params.submissionExternalId,
        { ipAddress, userAgent },
      );
    }

    const submitBody = body as {
      signedValues: SubmitSignatureInput['signedValues'];
      consentGiven: true;
    };

    return submitSignature(
      params.slug,
      {
        signedValues: submitBody.signedValues,
        consentGiven: submitBody.consentGiven,
      },
      ipAddress,
      userAgent,
      params.submissionExternalId,
    );
  }),
);
