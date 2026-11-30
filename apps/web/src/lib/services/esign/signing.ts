/**
 * E-sign service — Signing flow (token-authenticated).
 *
 * Moved verbatim from `esign-service.ts` (SVC-08), which remains the public
 * entry point and re-exports this module's public names. Import from
 * `@/lib/services/esign-service`, not from here.
 */
import {
  communities,
  createScopedClient,
  esignConsent,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  users,
} from '@propertypro/db';
import {
  and,
  eq,
  isNull,
  lt,
  or,
} from '@propertypro/db/filters';
// AUTHZ: Public e-sign links are authorized by possession of submissionExternalId + signer slug and must resolve across tenants before any community context exists.
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { ESIGN_CONSENT_TEXT, type EsignFieldsSchema } from '@propertypro/shared';
import { AppError, BadRequestError, NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import {
  type EsignSignerRecord,
  type EsignSubmissionRecord,
  type EsignTemplateRecord,
  type SubmitSignatureInput,
  type SubmitSignatureResult,
} from './types';
import { describeField, validateSignedValuesForSigner, withEffectiveStatus } from './helpers';
import { canEmbedPng, findUnsupportedCharacters } from '../esign-pdf-service';
import { checkAndCompleteSubmission } from './completion';
import { formatErrorForLog } from '@propertypro/shared/observability';

// ---------------------------------------------------------------------------
// Signing flow (token-authenticated — admin client for unscoped SELECTs, scoped client for mutations)
// ---------------------------------------------------------------------------

export async function getSignerContext(
  slug: string,
  expectedSubmissionExternalId?: string,
  options?: {
    /**
     * Record that the signer opened the link. Only the page load passes this: a
     * submit or decline is not an open, and the write is conditional so a
     * second load changes nothing and logs nothing.
     */
    markOpened?: { ipAddress: string; userAgent: string };
  },
): Promise<{
  signer: EsignSignerRecord;
  submission: EsignSubmissionRecord;
  /** Null for a one-off send, which has no template. */
  template: EsignTemplateRecord | null;
  /**
   * The layout this request was sent with — the submission's own snapshot,
   * falling back to the template for rows written before migration 0063.
   * Resolved once here so every signing-time consumer agrees.
   */
  fieldsSchema: EsignFieldsSchema | null;
  /** The PDF this request was sent with, resolved the same way. */
  sourceDocumentPath: string | null;
  isWaiting: boolean;
  waitingFor: string | null;
  community: { name: string; timeZone: string };
  /** Who sent the request, for the signer's page. Null if that account is gone. */
  sender: { name: string } | null;
  /** What to call this document on screen and in the signed file's name. */
  documentName: string;
}> {
  // Authorization contract: this unauthenticated public read is gated by
  // possession of the signing-link token pair (submissionExternalId + slug).
  // That token is the authorization boundary, so this lookup must bypass
  // tenant scoping and resolve directly against the app database.
  const db = createUnscopedClient();

  const signerRows = await db
    .select()
    .from(esignSigners)
    .where(and(eq(esignSigners.slug, slug), isNull(esignSigners.deletedAt)))
    .limit(1);

  if (signerRows.length === 0) {
    throw new NotFoundError('Invalid or expired signing link');
  }

  const signer = { ...(signerRows[0] as EsignSignerRecord) };

  const subRows = await db
    .select()
    .from(esignSubmissions)
    .where(and(eq(esignSubmissions.id, signer.submissionId), isNull(esignSubmissions.deletedAt)))
    .limit(1);

  if (subRows.length === 0) {
    throw new NotFoundError('Submission not found');
  }

  const submission = withEffectiveStatus({
    ...(subRows[0] as EsignSubmissionRecord),
  });

  if (
    expectedSubmissionExternalId &&
    submission.externalId !== expectedSubmissionExternalId
  ) {
    throw new NotFoundError('Invalid or expired signing link');
  }

  const tplRows =
    submission.templateId != null
      ? await db
          .select()
          .from(esignTemplates)
          .where(
            and(
              eq(esignTemplates.id, submission.templateId),
              isNull(esignTemplates.deletedAt),
            ),
          )
          .limit(1)
      : [];

  const template =
    tplRows.length > 0 ? { ...(tplRows[0] as EsignTemplateRecord) } : null;

  const [communityRows, senderRows] = await Promise.all([
    db
      .select({
        name: communities.name,
        timezone: communities.timezone,
        deletedAt: communities.deletedAt,
      })
      .from(communities)
      .where(eq(communities.id, signer.communityId))
      .limit(1),
    db
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, submission.createdBy))
      .limit(1),
  ]);

  const communityRow = communityRows[0];
  if (!communityRow || communityRow.deletedAt) {
    throw new UnprocessableEntityError(
      'This association is no longer active, so this document cannot be signed.',
    );
  }
  const community = { name: communityRow.name, timeZone: communityRow.timezone };
  const sender = senderRows[0] ? { name: senderRows[0].fullName } : null;
  const documentName =
    submission.messageSubject ?? template?.name ?? 'Document for signature';

  // Prefer what the request was sent with; fall back to the template only for
  // rows written before the snapshot existed.
  const fieldsSchema = submission.fieldsSchema ?? template?.fieldsSchema ?? null;
  const sourceDocumentPath =
    submission.sourceDocumentPath ?? template?.sourceDocumentPath ?? null;

  // A link with nothing to render: no snapshot, and the template it pointed at
  // is gone. Signing cannot proceed, and saying so beats a blank document.
  if (!fieldsSchema) {
    throw new NotFoundError('Template not found');
  }

  // Check sequential signing
  let isWaiting = false;
  let waitingFor: string | null = null;

  // A request that is no longer open is not "waiting" for anyone.
  if (submission.signingOrder === 'sequential' && submission.effectiveStatus === 'pending') {
    const priorSigners = await db
      .select({
        name: esignSigners.name,
        status: esignSigners.status,
        sortOrder: esignSigners.sortOrder,
      })
      .from(esignSigners)
      .where(
        and(
          eq(esignSigners.submissionId, signer.submissionId),
          eq(esignSigners.communityId, signer.communityId),
          isNull(esignSigners.deletedAt),
          lt(esignSigners.sortOrder, signer.sortOrder),
        ),
      );

    const incompleteSigners = priorSigners.filter(
      (candidate) => candidate.status !== 'completed',
    );

    if (incompleteSigners.length > 0) {
      const priorSigner = incompleteSigners.sort((left, right) => left.sortOrder - right.sortOrder)[0];
      isWaiting = true;
      waitingFor = priorSigner?.name ?? 'a previous signer';
    }
  }

  if (
    options?.markOpened &&
    !isWaiting &&
    submission.effectiveStatus === 'pending' &&
    signer.status === 'pending'
  ) {
    const scoped = createScopedClient(signer.communityId);
    const opened = await scoped.transaction(async (tx) => {
      const changed = await tx.update(
        esignSigners,
        { status: 'opened', openedAt: new Date() },
        and(eq(esignSigners.id, signer.id), eq(esignSigners.status, 'pending')),
      );
      if (changed.length === 0) return false;
      await tx.insert(esignEvents, {
        communityId: signer.communityId,
        submissionId: signer.submissionId,
        signerId: signer.id,
        eventType: 'opened',
        eventData: {},
        ipAddress: options.markOpened!.ipAddress,
        userAgent: options.markOpened!.userAgent,
      });
      return true;
    });
    if (opened) signer.status = 'opened';
  }

  return {
    signer,
    submission,
    template,
    fieldsSchema,
    sourceDocumentPath,
    isWaiting,
    waitingFor,
    community,
    sender,
    documentName,
  };
}

/** The sentence for a request that is no longer open to signing, by its status. */
function closedRequestMessage(status: string): string {
  switch (status) {
    case 'cancelled':
      return 'This signing request has been canceled';
    case 'expired':
      return 'This signing request has expired';
    case 'declined':
      return 'Another signer declined this request, so it can no longer be signed';
    case 'processing':
      return 'Everyone has signed and the document is being finalized. Nothing more is needed from you';
    case 'processing_failed':
      return 'Everyone has signed. The signed copy is still being prepared, so there is nothing more to sign';
    case 'completed':
      return 'This document has already been fully signed';
    default:
      return 'This signing request is no longer open';
  }
}

function alreadySignedError(): AppError {
  return new AppError('You have already signed this document', 422, 'ESIGN_ALREADY_SIGNED');
}

/** Whether this signer can sign or decline right now: the one rule the page and both writes share. */
export function signerContextCanAct(
  context: Pick<Awaited<ReturnType<typeof getSignerContext>>, 'signer' | 'submission' | 'isWaiting'>,
): boolean {
  return (
    context.submission.effectiveStatus === 'pending' &&
    (context.signer.status === 'pending' || context.signer.status === 'opened') &&
    !context.isWaiting
  );
}

function assertSignerContextCanAct(
  context: Awaited<ReturnType<typeof getSignerContext>>,
): void {
  const { signer, submission, isWaiting } = context;

  if (signer.status === 'completed') {
    throw alreadySignedError();
  }
  if (signer.status === 'declined') {
    throw new UnprocessableEntityError('You have declined to sign this document');
  }
  if (submission.effectiveStatus !== 'pending') {
    throw new UnprocessableEntityError(
      closedRequestMessage(submission.effectiveStatus ?? submission.status),
    );
  }
  if (isWaiting) {
    throw new UnprocessableEntityError(
      'This signing request is waiting for a previous signer to complete first',
    );
  }
}

/** Fitting text to a box costs more the longer it is, and anyone with a link can send it. */
const MAX_TEXT_CHARS = 1_000;

/**
 * Refuse what finalizing could not draw, while the signer is still on the page
 * and can fix it: an image pdf-lib cannot embed, or text the document font has
 * no glyph for. A signature stored today and rejected at completion would
 * strand every signer.
 */
async function assertValuesDrawable(
  signedValues: SubmitSignatureInput['signedValues'],
  fieldsSchema: EsignFieldsSchema,
): Promise<void> {
  const fieldsById = new Map(fieldsSchema.fields.map((field) => [field.id, field]));
  const embeddable = new Map<string, boolean>();

  for (const entry of Object.values(signedValues)) {
    const field = fieldsById.get(entry.fieldId);
    if (!field) continue;
    const label = describeField(field);

    if (entry.type === 'signature' || entry.type === 'initials') {
      let ok = embeddable.get(entry.value);
      if (ok === undefined) {
        ok = await canEmbedPng(entry.value);
        embeddable.set(entry.value, ok);
      }
      if (!ok) {
        throw new BadRequestError(
          `Your ${entry.type === 'initials' ? 'initials' : 'signature'} for "${label}" could not be read as an image. Draw it again and try again.`,
        );
      }
    } else if (entry.type === 'text') {
      if (entry.value.length > MAX_TEXT_CHARS) {
        throw new BadRequestError(
          `"${label}" is too long. Use at most ${MAX_TEXT_CHARS.toLocaleString('en-US')} characters.`,
        );
      }
      const missing = await findUnsupportedCharacters([entry.value]);
      if (missing.length > 0) {
        throw new BadRequestError(
          `"${label}" has characters that cannot be printed on the document: ${missing.join(' ')}. Remove them and try again.`,
        );
      }
    }
  }
}

export async function submitSignature(
  slug: string,
  input: SubmitSignatureInput,
  ipAddress: string,
  userAgent: string,
  expectedSubmissionExternalId?: string,
): Promise<SubmitSignatureResult> {
  const context = await getSignerContext(
    slug,
    expectedSubmissionExternalId,
  );
  assertSignerContextCanAct(context);
  const { signer, fieldsSchema, community } = context;

  const now = new Date();
  const signedValues = validateSignedValuesForSigner(signer, fieldsSchema, input.signedValues, {
    now,
    timeZone: community.timeZone,
  });
  await assertValuesDrawable(signedValues, fieldsSchema!);

  const scoped = createScopedClient(signer.communityId);

  // One transaction, so a signature, its event and its consent land together or
  // not at all. Touching the submission row first takes its lock: a decline or
  // cancel that got there first has already changed its status and this
  // update matches nothing, and one that arrives later waits for this commit.
  await scoped.transaction(async (tx) => {
    const open = await tx.update(
      esignSubmissions,
      { updatedAt: now },
      and(eq(esignSubmissions.id, signer.submissionId), eq(esignSubmissions.status, 'pending')),
    );
    if (open.length === 0) {
      const current = await tx.selectFrom(
        esignSubmissions,
        {},
        eq(esignSubmissions.id, signer.submissionId),
      );
      throw new UnprocessableEntityError(
        closedRequestMessage(String((current[0] as { status?: string } | undefined)?.status ?? '')),
      );
    }

    // Atomic guard: only proceed if signer is still pending/opened (prevents double-sign race)
    const updated = await tx.update(
      esignSigners,
      { signedValues, status: 'completed', completedAt: now },
      and(
        eq(esignSigners.id, signer.id),
        or(eq(esignSigners.status, 'pending'), eq(esignSigners.status, 'opened')),
      ),
    );
    if (updated.length === 0) {
      throw alreadySignedError();
    }

    await tx.insert(esignEvents, {
      communityId: signer.communityId,
      submissionId: signer.submissionId,
      signerId: signer.id,
      eventType: 'signer_completed',
      eventData: { fieldCount: Object.keys(signedValues).length },
      ipAddress,
      userAgent,
    });

    // Dual-path consent (§2.2)
    if (signer.userId) {
      const existing = await tx.selectFrom(
        esignConsent,
        {},
        and(eq(esignConsent.userId, signer.userId), isNull(esignConsent.revokedAt)),
      );

      if (existing.length === 0) {
        await tx.insert(esignConsent, {
          communityId: signer.communityId,
          userId: signer.userId,
          consentGiven: true,
          consentText: ESIGN_CONSENT_TEXT,
          ipAddress,
          userAgent,
        });
      }
    }

    await tx.insert(esignEvents, {
      communityId: signer.communityId,
      submissionId: signer.submissionId,
      signerId: signer.id,
      eventType: 'consent_given',
      eventData: { consentText: ESIGN_CONSENT_TEXT },
      ipAddress,
      userAgent,
    });
  });

  // The signature is saved above. Whatever finalizing does from here, this
  // signer must not be told their signature failed.
  let completionStatus: SubmitSignatureResult['submissionStatus'];
  try {
    completionStatus = (await checkAndCompleteSubmission(signer.communityId, signer.submissionId)).status;
  } catch (error) {
    console.error('[esign-service] finalizing after a signature threw', {
      submissionId: signer.submissionId,
      error: formatErrorForLog(error),
    });
    completionStatus = 'processing_failed';
  }

  if (completionStatus === 'processing_failed') {
    return {
      success: true,
      signerStatus: 'completed',
      submissionStatus: completionStatus,
      message:
        'Your signature is saved. The signed copy could not be created yet, and the sender can retry it.',
    };
  }

  if (completionStatus === 'processing') {
    return {
      success: true,
      signerStatus: 'completed',
      submissionStatus: completionStatus,
      message: 'Your signature is saved and the signed document is being finalized.',
    };
  }

  return {
    success: true,
    signerStatus: 'completed',
    submissionStatus: completionStatus,
  };
}

export async function declineSigning(
  slug: string,
  reason?: string,
  expectedSubmissionExternalId?: string,
  meta?: { ipAddress: string; userAgent: string },
): Promise<{ success: boolean }> {
  const context = await getSignerContext(slug, expectedSubmissionExternalId);
  assertSignerContextCanAct(context);
  const { signer } = context;
  const scoped = createScopedClient(signer.communityId);

  // Same lock order as submitSignature: the submission row first. Whichever of
  // a sign, a decline or a cancel gets there first wins, and the others find
  // the request no longer pending and are refused.
  await scoped.transaction(async (tx) => {
    const closed = await tx.update(
      esignSubmissions,
      { status: 'declined' },
      and(eq(esignSubmissions.id, signer.submissionId), eq(esignSubmissions.status, 'pending')),
    );
    if (closed.length === 0) {
      const current = await tx.selectFrom(
        esignSubmissions,
        {},
        eq(esignSubmissions.id, signer.submissionId),
      );
      throw new UnprocessableEntityError(
        closedRequestMessage(String((current[0] as { status?: string } | undefined)?.status ?? '')),
      );
    }

    const declined = await tx.update(
      esignSigners,
      { status: 'declined' },
      and(
        eq(esignSigners.id, signer.id),
        or(eq(esignSigners.status, 'pending'), eq(esignSigners.status, 'opened')),
      ),
    );
    if (declined.length === 0) {
      throw alreadySignedError();
    }

    await tx.insert(esignEvents, {
      communityId: signer.communityId,
      submissionId: signer.submissionId,
      signerId: signer.id,
      eventType: 'declined',
      eventData: { reason: reason ?? null },
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
    });
  });

  return { success: true };
}
