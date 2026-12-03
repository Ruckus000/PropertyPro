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
  logAuditEvent,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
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
import {
  ESIGN_CONSENT_TEXT,
  ESIGN_CONSENT_VERSION,
  ESIGN_DISCLOSURE,
  type EsignFieldsSchema,
} from '@propertypro/shared';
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
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import {
  notifyDeclined,
  notifyFinalizeFailed,
  sendInvitations,
} from './notifications';
import { codeRequiredError, identifiedBy, isLockedFor } from './access';
import { formatErrorForLog } from '@propertypro/shared/observability';
import { cleanSignerText, clipUserAgent } from './text';
import { logFailure } from './log';

// ---------------------------------------------------------------------------
// Signing flow (token-authenticated — admin client for unscoped SELECTs, scoped client for mutations)
// ---------------------------------------------------------------------------

/** A link nobody holds: mistyped, cut off by an email program, or replaced when the sender corrected it. */
const DEAD_LINK_MESSAGE =
  'This signing link does not work. Parts of it may be missing, or the sender may have replaced it with a newer one. Open the link in the latest email you were sent, or ask the person who sent it.';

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
    /**
     * What to say when the association is no longer active. The default speaks
     * to someone about to sign; a caller with another purpose supplies its own.
     */
    inactiveMessage?: string;
    /** The token this browser was given for the right code, when it has one. */
    accessToken?: string | null;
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
  /** What to call this document on screen and in the signed file's name. */
  documentName: string;
  /**
   * Signers who have not signed. Read only for a signer who has signed on a
   * request still stored as pending past its expiry, the one case that cannot
   * be told apart from a request that expired unfinished without it.
   */
  unsignedCount?: number;
  /**
   * The request asks for an emailed code and this browser has not entered it.
   * The caller must not show the document, its name or who it is for.
   */
  locked: boolean;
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
    throw new NotFoundError(DEAD_LINK_MESSAGE);
  }

  const signer = { ...(signerRows[0] as EsignSignerRecord) };

  const subRows = await db
    .select()
    .from(esignSubmissions)
    .where(and(eq(esignSubmissions.id, signer.submissionId), isNull(esignSubmissions.deletedAt)))
    .limit(1);

  if (subRows.length === 0) {
    throw new NotFoundError(DEAD_LINK_MESSAGE);
  }

  const submission = withEffectiveStatus({
    ...(subRows[0] as EsignSubmissionRecord),
  });

  if (
    expectedSubmissionExternalId &&
    submission.externalId !== expectedSubmissionExternalId
  ) {
    throw new NotFoundError(DEAD_LINK_MESSAGE);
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

  const communityRows = await db
    .select({
      name: communities.name,
      timezone: communities.timezone,
      deletedAt: communities.deletedAt,
    })
    .from(communities)
    .where(eq(communities.id, signer.communityId))
    .limit(1);

  const communityRow = communityRows[0];
  if (!communityRow || communityRow.deletedAt) {
    throw new UnprocessableEntityError(
      options?.inactiveMessage ?? 'This association is no longer active, so this document cannot be signed.',
    );
  }
  const community = { name: communityRow.name, timeZone: communityRow.timezone };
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
    throw new NotFoundError("This request's document could not be found. Ask the person who sent it for a new link.");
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

  let unsignedCount: number | undefined;
  if (
    signer.status === 'completed' &&
    submission.status === 'pending' &&
    submission.effectiveStatus === 'expired'
  ) {
    const rows = await db
      .select({ status: esignSigners.status })
      .from(esignSigners)
      .where(
        and(
          eq(esignSigners.submissionId, signer.submissionId),
          eq(esignSigners.communityId, signer.communityId),
          isNull(esignSigners.deletedAt),
        ),
      );
    unsignedCount = rows.filter((row) => row.status !== 'completed').length;
  }

  const locked = isLockedFor(submission, signer, options?.accessToken);

  if (
    options?.markOpened &&
    // Someone who has not entered the code has not seen the document.
    !locked &&
    !isWaiting &&
    submission.effectiveStatus === 'pending' &&
    signer.status === 'pending'
  ) {
    const scoped = createScopedClient(signer.communityId);
    const opened = await scoped.transaction(async (tx) => {
      const changed = await tx.update(
        esignSigners,
        { status: 'opened', openedAt: new Date() },
        // The link too: the sender may have corrected this signer since the read
        // above, and the new person has opened nothing.
        and(eq(esignSigners.id, signer.id), eq(esignSigners.status, 'pending'), eq(esignSigners.slug, slug)),
      );
      if (changed.length === 0) return false;
      await tx.insert(esignEvents, {
        communityId: signer.communityId,
        submissionId: signer.submissionId,
        signerId: signer.id,
        eventType: 'opened',
        eventData: {},
        ipAddress: options.markOpened!.ipAddress,
        userAgent: clipUserAgent(options.markOpened!.userAgent),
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
    documentName,
    unsignedCount,
    locked,
  };
}

/** This signer closed the request by choosing to sign on paper instead. */
export async function askedForPaper(
  context: Pick<Awaited<ReturnType<typeof getSignerContext>>, 'signer' | 'locked'>,
): Promise<boolean> {
  if (context.locked || context.signer.status !== 'declined') return false;
  const rows = (await createScopedClient(context.signer.communityId).selectFrom(
    esignEvents,
    { eventData: esignEvents.eventData },
    and(eq(esignEvents.signerId, context.signer.id), eq(esignEvents.eventType, 'declined')),
  )) as Array<{ eventData: { paper?: unknown } | null }>;
  return rows.some((row) => row.eventData?.paper === true);
}

/** Why the sender canceled, in their words, when they gave a reason. */
export async function getCancelReason(
  context: Pick<Awaited<ReturnType<typeof getSignerContext>>, 'signer' | 'submission' | 'locked'>,
): Promise<string | null> {
  if (context.locked || context.submission.status !== 'cancelled') return null;
  const rows = (await createScopedClient(context.signer.communityId).selectFrom(
    esignEvents,
    {},
    and(eq(esignEvents.submissionId, context.submission.id), eq(esignEvents.eventType, 'cancelled')),
  )) as Array<{ eventData: { reason?: unknown } | null }>;
  const reason = rows[0]?.eventData?.reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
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
      return 'Everyone has signed and the document is being finished. Nothing more is needed from you';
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
  if (context.locked) throw codeRequiredError();
}

/**
 * The same rules once more, on rows read under the submission's lock. Between
 * the page's read and this moment the sender may have corrected the address
 * (the link in hand is dead) or turned the code on.
 */
async function assertLinkStillOpens(
  tx: Pick<ReturnType<typeof createScopedClient>, 'selectFrom'>,
  submission: EsignSubmissionRecord,
  signerId: number,
  slug: string,
  accessToken: string | null | undefined,
): Promise<EsignSignerRecord> {
  const rows = (await tx.selectFrom(esignSigners, {}, eq(esignSigners.id, signerId))) as EsignSignerRecord[];
  const fresh = rows[0];
  if (!fresh || fresh.slug !== slug) throw new NotFoundError(DEAD_LINK_MESSAGE);
  if (isLockedFor(submission, fresh, accessToken)) throw codeRequiredError();
  return fresh;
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
  rawUserAgent: string,
  expectedSubmissionExternalId?: string,
  accessToken?: string | null,
): Promise<SubmitSignatureResult> {
  const userAgent = clipUserAgent(rawUserAgent);
  const context = await getSignerContext(slug, expectedSubmissionExternalId, { accessToken });
  assertSignerContextCanAct(context);
  // Consent is a record of the words shown. A page loaded before they changed
  // showed other words, so it reloads (what was filled in is kept) and shows these.
  if (input.consentVersion !== ESIGN_CONSENT_VERSION) {
    throw new AppError(
      'The terms on this page were updated. Reload the page to read them; what you filled in is kept.',
      400,
      'ESIGN_CONSENT_STALE',
    );
  }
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
  const { unblocked, signersNow } = await scoped.transaction(async (tx) => {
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

    const requestNow = open[0] as EsignSubmissionRecord;
    const signerNow = await assertLinkStillOpens(tx, requestNow, signer.id, slug, accessToken);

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
      eventData: {
        fieldCount: Object.keys(signedValues).length,
        identifiedBy: identifiedBy(requestNow, signerNow),
      },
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
          consentVersion: ESIGN_CONSENT_VERSION,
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
      // The words shown, kept whole: the version names them, these prove them.
      eventData: {
        consentText: ESIGN_CONSENT_TEXT,
        consentVersion: ESIGN_CONSENT_VERSION,
        disclosure: ESIGN_DISCLOSURE,
      },
      ipAddress,
      userAgent,
    });

    // Who this signature let in. The submission row lock taken above serializes
    // signers, so of two people finishing at once exactly one transaction sees
    // the transition from blocked to not blocked.
    const after = (await tx.selectFrom(
      esignSigners,
      {},
      eq(esignSigners.submissionId, signer.submissionId),
    )) as EsignSignerRecord[];
    const before = after.map((row) => (row.id === signer.id ? { ...row, status: signer.status } : row));
    const order = context.submission.signingOrder;
    const nowOpen = after.filter(
      (row) =>
        (row.status === 'pending' || row.status === 'opened') &&
        findBlockingPriorSigner(order, before, row) !== null &&
        findBlockingPriorSigner(order, after, row) === null,
    );
    return { unblocked: nowOpen, signersNow: after };
  });

  // Signers behind this one are invited only when links are not being shared
  // by hand, and only after the signature is safely committed.
  if (unblocked.length > 0 && context.submission.sendEmail) {
    await sendInvitations({
      communityId: signer.communityId,
      submission: context.submission,
      signers: signersNow,
      inviteIds: unblocked.map((row) => row.id),
      kind: 'turn',
      documentName: context.documentName,
    });
  }

  // The signature is saved above. Whatever finalizing does from here, this
  // signer must not be told their signature failed.
  let completionStatus: SubmitSignatureResult['submissionStatus'];
  let failedHere = false;
  try {
    const completion = await checkAndCompleteSubmission(signer.communityId, signer.submissionId);
    completionStatus = completion.status;
    failedHere = completion.failedHere === true;
  } catch (error) {
    console.error('[esign-service] finalizing after a signature threw', {
      submissionId: signer.submissionId,
      error: formatErrorForLog(error),
    });
    // Only a request every signer has signed can be a failed signed copy. With
    // signers still to come, finalizing was never due, and the sender must not
    // be told a copy failed that nobody has asked for yet.
    const everyoneSigned = signersNow.length > 0 && signersNow.every((row) => row.status === 'completed');
    completionStatus = everyoneSigned ? 'processing_failed' : 'pending';
    failedHere = everyoneSigned;
  }

  // The sender is not on this page, so a signed copy that could not be made is
  // theirs to hear about now. The manager's retry does not call this: they are
  // already looking at the result.
  if (failedHere) {
    await notifyFinalizeFailed({ communityId: signer.communityId, submission: context.submission });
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
      message: 'Your signature is saved and the signed document is being finished.',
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
  accessToken?: string | null,
  /** The signer chose to sign on paper instead: recorded, and the sender told, as such. */
  options?: { onPaper?: boolean },
): Promise<{ success: boolean }> {
  const onPaper = options?.onPaper === true;
  const context = await getSignerContext(slug, expectedSubmissionExternalId, { accessToken });
  assertSignerContextCanAct(context);
  const { signer } = context;
  // The same text is stored and emailed: no control or invisible character
  // (a NUL would make the database refuse the whole decline).
  const cleanReason = (reason ? cleanSignerText(reason) : '') || null;
  const scoped = createScopedClient(signer.communityId);

  // Same lock order as submitSignature: the submission row first. Whichever of
  // a sign, a decline or a cancel gets there first wins, and the others find
  // the request no longer pending and are refused.
  const signersBefore = await scoped.transaction(async (tx) => {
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

    await assertLinkStillOpens(tx, closed[0] as EsignSubmissionRecord, signer.id, slug, accessToken);

    // Read before the decliner's own row changes, so who had been invited is
    // judged as it stood when they declined.
    const rows = (await tx.selectFrom(
      esignSigners,
      {},
      eq(esignSigners.submissionId, signer.submissionId),
    )) as EsignSignerRecord[];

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
      eventData: onPaper ? { reason: cleanReason, paper: true } : { reason: cleanReason },
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta ? clipUserAgent(meta.userAgent) : null,
    });
    return rows;
  });

  // The decline is committed: a lost audit row must not tell the signer it failed.
  try {
    await logAuditEvent({
      userId: null,
      action: 'esign_submission_declined',
      resourceType: 'esign_submission',
      resourceId: String(signer.submissionId),
      communityId: signer.communityId,
      metadata: { signerId: signer.id, onPaper },
    });
  } catch (error) {
    logFailure('[esign-service] could not audit a decline', error);
  }

  await notifyDeclined({
    communityId: signer.communityId,
    submission: context.submission,
    signers: signersBefore,
    declinerId: signer.id,
    reason: cleanReason,
    onPaper,
  });

  return { success: true };
}
