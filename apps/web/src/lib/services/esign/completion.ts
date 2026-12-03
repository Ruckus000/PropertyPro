/**
 * E-sign service — Completion logic (internal — not re-exported by the barrel).
 *
 * `finalizeSubmission` is re-exported by the `esign-service` barrel for the
 * manager's retry route; `checkAndCompleteSubmission` is for `esign/signing.ts`
 * only and stays internal.
 */
import {
  createScopedClient,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  logAuditEvent,
} from '@propertypro/db';
import crypto from 'node:crypto';
import { and, eq, lt, or } from '@propertypro/db/filters';
import { type EsignFieldsSchema, type EsignSubmissionStatus } from '@propertypro/shared';
import { flattenSignedPdf, computeDocumentHash, uploadSignedDocument } from '../esign-pdf-service';
import { NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import { type EsignSignerRecord, type EsignSubmissionRecord, type EsignTemplateRecord } from './types';
import { notifyCompleted } from './notifications';
import { fileCompletedRequest, fileSignedRecord } from './filing';
import { STALE_PROCESSING_MS } from './helpers';
import { buildCertificateFacts } from './certificate';
import { logFailure } from './log';

/** The state change is committed: a lost audit row is logged, never reported to a signer as a failure. */
async function auditQuietly(
  communityId: number,
  submissionId: number,
  action: 'esign_submission_completed' | 'esign_submission_finalize_failed',
): Promise<void> {
  try {
    await logAuditEvent({
      userId: null,
      action,
      resourceType: 'esign_submission',
      resourceId: String(submissionId),
      communityId,
    });
  } catch (error) {
    logFailure('[esign-service] could not audit finalizing', error);
  }
}

// ---------------------------------------------------------------------------
// Completion logic
// ---------------------------------------------------------------------------

interface SubmissionCompletionResult {
  status: Extract<
    EsignSubmissionStatus,
    'pending' | 'processing' | 'completed' | 'processing_failed'
  >;
  message?: string;
  /** This attempt held the claim and marked the request failed, so the sender has not been told yet. */
  failedHere?: boolean;
}

type ScopedClient = ReturnType<typeof createScopedClient>;
type Row = Record<string, unknown>;

/**
 * Called after each signature. Finalizes only when every signer has signed, and
 * only for the one caller that wins the claim.
 */
export async function checkAndCompleteSubmission(
  communityId: number,
  submissionId: number,
): Promise<SubmissionCompletionResult> {
  const scoped = createScopedClient(communityId);

  const signerRows = await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, submissionId),
  );

  if (signerRows.length === 0) {
    return { status: 'pending' };
  }

  const allCompleted = signerRows.every((s) => (s as Row).status === 'completed');
  if (!allCompleted) {
    return { status: 'pending' };
  }

  // Atomic guard: only one concurrent caller can claim the finalization slot
  const guardRows = await scoped.update(
    esignSubmissions,
    { status: 'processing', updatedAt: new Date() },
    and(eq(esignSubmissions.id, submissionId), eq(esignSubmissions.status, 'pending')),
  );

  const claimed = guardRows[0] as Row | undefined;
  if (!claimed) {
    const current = await currentStatus(scoped, submissionId);
    if (current === 'processing' || current === 'completed' || current === 'processing_failed') {
      return { status: current };
    }
    return { status: 'pending' };
  }

  return runFinalization(scoped, communityId, submissionId, claimed, signerRows as Row[]);
}

/**
 * Re-run finalization for a request that signing left unfinished: one that
 * failed, one whose worker died mid-way (`processing` for over two minutes), or
 * one where the last signature was saved and the process stopped before
 * finalizing. Claims the request atomically, so two managers clicking at once
 * finalize it once; the loser is told why it did not run.
 */
export async function finalizeSubmission(
  communityId: number,
  submissionId: number,
  actor: { userId: string; requestId?: string | null },
): Promise<{ status: EsignSubmissionStatus }> {
  const scoped = createScopedClient(communityId);

  const submissionRows = await scoped.selectFrom(
    esignSubmissions,
    {},
    eq(esignSubmissions.id, submissionId),
  );
  if (submissionRows.length === 0) {
    throw new NotFoundError('Signing request not found');
  }
  const existing = submissionRows[0] as Row;
  if (existing.status === 'completed' && existing.linkedDocumentId == null) {
    return fileCompletedRequest(communityId, submissionId, actor);
  }

  const signerRows = (await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, submissionId),
  )) as Row[];
  const everyoneSigned =
    signerRows.length > 0 && signerRows.every((signer) => signer.status === 'completed');

  const claimedRows = await scoped.update(
    esignSubmissions,
    { status: 'processing', updatedAt: new Date() },
    and(
      eq(esignSubmissions.id, submissionId),
      or(
        eq(esignSubmissions.status, 'processing_failed'),
        and(
          eq(esignSubmissions.status, 'processing'),
          lt(esignSubmissions.updatedAt, new Date(Date.now() - STALE_PROCESSING_MS)),
        ),
        // Only a request whose signers all signed may be pushed from pending.
        everyoneSigned ? eq(esignSubmissions.status, 'pending') : undefined,
      ),
    ),
  );

  const claimed = claimedRows[0] as Row | undefined;
  if (!claimed) {
    const current = await currentStatus(scoped, submissionId);
    throw new UnprocessableEntityError(notFinalizableMessage(current));
  }

  await logAuditEvent({
    userId: actor.userId,
    action: 'esign_submission_finalize_retried',
    resourceType: 'esign_submission',
    resourceId: String(submissionId),
    communityId,
    metadata: { requestId: actor.requestId ?? null },
  });

  const result = await runFinalization(scoped, communityId, submissionId, claimed, signerRows);
  return { status: result.status };
}

function notFinalizableMessage(status: string | undefined): string {
  switch (status) {
    case 'completed':
      return 'This request is already complete.';
    case 'processing':
      return 'This request is being finalized right now. Check again in a couple of minutes.';
    case 'pending':
      return 'This request cannot be finalized until every signer has signed.';
    case 'cancelled':
    case 'declined':
    case 'expired':
      return 'This request is closed, so it cannot be finalized.';
    default:
      return 'This request cannot be finalized right now.';
  }
}

async function currentStatus(
  scoped: ScopedClient,
  submissionId: number,
): Promise<string | undefined> {
  const rows = await scoped.selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId));
  return (rows[0] as Row | undefined)?.status as string | undefined;
}

async function runFinalization(
  scoped: ScopedClient,
  communityId: number,
  submissionId: number,
  sub: Row,
  signerRows: Row[],
): Promise<SubmissionCompletionResult> {
  // Flatten against what the request was SENT with, not the template as it
  // stands now: a template edited after sending would otherwise produce a
  // signed PDF whose boxes do not match the document anyone signed.
  const templateId = sub.templateId as number | null;
  const tplRows =
    templateId != null
      ? await scoped.selectFrom(esignTemplates, {}, eq(esignTemplates.id, templateId))
      : [];

  const tpl = tplRows[0] as EsignTemplateRecord | undefined;
  const finalSchema =
    (sub.fieldsSchema as EsignFieldsSchema | null) ?? tpl?.fieldsSchema ?? null;
  const finalSourcePath =
    (sub.sourceDocumentPath as string | null) ?? tpl?.sourceDocumentPath ?? null;
  const documentName = (sub.messageSubject as string | null) ?? tpl?.name ?? 'document';

  // Only the attempt that still holds the `processing` claim may write a
  // result; a stale one that lost the claim must not overwrite the winner.
  const holdsClaim = and(
    eq(esignSubmissions.id, submissionId),
    eq(esignSubmissions.status, 'processing'),
  );

  const fail = async (message: string, error?: string): Promise<SubmissionCompletionResult> => {
    const failedHere = await scoped.transaction(async (tx) => {
      const changed = await tx.update(
        esignSubmissions,
        { status: 'processing_failed', updatedAt: new Date() },
        holdsClaim,
      );
      if (changed.length === 0) return false;
      await tx.insert(esignEvents, {
        communityId,
        submissionId,
        eventType: 'submission_processing_failed',
        eventData: error ? { message, error } : { message },
      });
      return true;
    });
    if (failedHere) await auditQuietly(communityId, submissionId, 'esign_submission_finalize_failed');
    return { status: 'processing_failed', message, failedHere };
  };

  if (!finalSchema || !finalSourcePath || finalSourcePath.trim().length === 0) {
    return fail('The signed document could not be finalized because the source PDF is unavailable.');
  }

  try {
    const signers = signerRows.map((row) => ({
      role: row.role as string,
      signed_values: row.signedValues as Record<string, { fieldId: string; type: string; value: string; signedAt: string }> | null,
    }));

    // One instant for the certificate and the row, so the two never disagree.
    // A certificate that cannot be read fails the attempt on purpose: a signed
    // copy without its proof is worse than one the manager retries.
    const completedAt = new Date();
    const certificate = await buildCertificateFacts({
      scoped,
      communityId,
      submission: sub,
      signerRows,
      documentName,
      completedAt,
    });
    const pdfBytes = await flattenSignedPdf(finalSourcePath, signers, finalSchema, certificate);

    const hash = computeDocumentHash(pdfBytes);
    const safeName = documentName.replace(/[^a-zA-Z0-9-_]/g, '_');
    // A fresh name per attempt: a stale attempt that loses the claim must not
    // overwrite the bytes the winner's document hash was computed from.
    // ponytail: a losing attempt leaves its PDF in storage unreferenced.
    // Trigger: storage shows more than one signed PDF per request in volume.
    const attempt = crypto.randomUUID().slice(0, 8);
    const storagePath = await uploadSignedDocument(
      communityId,
      submissionId,
      pdfBytes,
      `${safeName}_signed_${attempt}.pdf`,
    );

    const completedRow = await scoped.transaction(async (tx) => {
      const changed = await tx.update(
        esignSubmissions,
        {
          status: 'completed',
          completedAt,
          documentHash: hash,
          signedDocumentPath: storagePath,
          updatedAt: new Date(),
        },
        holdsClaim,
      );
      if (changed.length === 0) return null;
      await tx.insert(esignEvents, {
        communityId,
        submissionId,
        eventType: 'submission_completed',
        eventData: { documentHash: hash, signerCount: signerRows.length },
      });
      return changed[0] as EsignSubmissionRecord;
    });

    if (!completedRow) {
      const current = await currentStatus(scoped, submissionId);
      return { status: current === 'completed' ? 'completed' : 'processing' };
    }
    await auditQuietly(communityId, submissionId, 'esign_submission_completed');
    // Only the attempt that wrote the result tells people, so the emails go out once.
    await notifyCompleted({
      communityId,
      submission: completedRow,
      signers: signerRows as unknown as EsignSignerRecord[],
    });
    // Never throws: a request that could not be filed is still complete.
    await fileSignedRecord(communityId, submissionId);
    return { status: 'completed' };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('[esign-service] failed to finalize submission', { submissionId, error: detail });
    return fail('The signature was captured, but we could not finalize the signed document.', detail);
  }
}
