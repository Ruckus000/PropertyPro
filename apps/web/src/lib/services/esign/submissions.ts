/**
 * E-sign service — Submission lifecycle (incl. getSubmission / cancelSubmission / sendReminder, which sat below the my-pending banner in the monolith).
 *
 * Moved verbatim from `esign-service.ts` (SVC-08), which remains the public
 * entry point and re-exports this module's public names. Import from
 * `@/lib/services/esign-service`, not from here.
 */
import crypto from 'node:crypto';
import { EsignReminderEmail } from '@propertypro/email';
import {
  communities,
  createScopedClient,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  logAuditEvent,
} from '@propertypro/db';
import { and, eq, inArray, lt, or } from '@propertypro/db/filters';
import { ESIGN_MAX_REMINDERS, type EsignFieldsSchema, type EsignSubmissionStatus } from '@propertypro/shared';
import { AppError, BadRequestError, ConflictError, NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import { isNamedUniqueViolation } from '@/lib/db/postgres-error';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import { formatErrorForLog } from '@propertypro/shared/observability';
import {
  type CreateSubmissionInput,
  type EsignEventRecord,
  type EsignSignerRecord,
  type EsignSubmissionRecord,
  type EsignTemplateRecord,
} from './types';
import {
  buildSigningUrl,
  formatReminderExpiresAt,
  generateExternalId,
  generateSigningSlug,
  requireRenderableSourceDocument,
  toEmailSigningOrder,
  STALE_PROCESSING_MS,
  validateFieldsSchema,
  withEffectiveStatus,
} from './helpers';
import { getTemplate } from './templates';
import {
  assertEveryFieldRoleHasASigner,
  assertEverySignerHasAField,
  assertNotPastExpiry,
  assertRolesUnique,
} from './send-checks';
import {
  cleanSubject,
  notifyCanceled,
  resolveRequestSender,
  sendInvitations,
  sendWithDeadline,
} from './notifications';

/** The unique constraint on `esign_submissions.external_id`. */
const EXTERNAL_ID_CONSTRAINT = 'esign_submissions_external_id_unique';

/**
 * A request key becomes the request's external id, so the unique constraint on
 * that column is what makes a repeated send one request. The community and the
 * user are part of the hash: the same key from someone else, or in another
 * community, is a different request.
 */
function externalIdForRequestKey(communityId: number, userId: string, requestKey: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`${communityId}:${userId}:${requestKey}`)
    .digest('hex')
    .slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** What the sender is told about the invitations of a request they just sent. */
export interface SubmissionDelivery {
  /** The sender asked for the app to email the signers. */
  requested: boolean;
  sent: number;
  /** Signers not invited yet because it is not their turn. */
  waiting: number;
  failed: Array<{ signerId: number; name: string }>;
}

// ---------------------------------------------------------------------------
// Submission lifecycle
// ---------------------------------------------------------------------------

export async function createSubmission(
  communityId: number,
  userId: string,
  input: CreateSubmissionInput,
  requestId?: string | null,
  /**
   * The template the caller already read and checked its PDF for. Passing it
   * means the file that was inspected is the layout and file that are sent,
   * with no second read in between to disagree.
   */
  checked?: { template: EsignTemplateRecord | null },
): Promise<{
  submission: EsignSubmissionRecord;
  signers: EsignSignerRecord[];
  delivery: SubmissionDelivery | null;
  replayed: boolean;
}> {
  // A request is sent either from a saved template or from a document that has
  // no template. Both end in the same row: the field layout and the PDF are
  // stored on the submission either way, so nothing downstream has to care
  // which one it came from.
  let template: EsignTemplateRecord | null = null;
  let fieldsSchema: EsignFieldsSchema;
  let sourceDocumentPath: string;
  let documentName: string;

  if (input.templateId !== undefined) {
    template = checked?.template ?? (await getTemplate(communityId, input.templateId));
    if (template.status === 'archived') {
      throw new UnprocessableEntityError('This template is archived. Restore it before sending.');
    }
    if (!template.fieldsSchema) {
      throw new BadRequestError('Template has no field definitions');
    }
    requireRenderableSourceDocument(template);
    validateFieldsSchema(template.fieldsSchema);
    fieldsSchema = template.fieldsSchema;
    sourceDocumentPath = template.sourceDocumentPath as string;
    documentName = template.name;
  } else if (input.document) {
    // A saved template's layout is checked when the template is created. A
    // one-off layout is never saved, so this is its only check — and two of
    // the rules have no equivalent in the route contract: a field can sit
    // inside 0-100 on both axes and still run off the page once its width is
    // added, and a field can name a role the layout never declares, which no
    // signer can fill.
    validateFieldsSchema(input.document.fieldsSchema);
    fieldsSchema = input.document.fieldsSchema;
    sourceDocumentPath = input.document.sourceDocumentPath;
    documentName = input.document.name;
  } else {
    throw new BadRequestError('A signature request needs a template or a document');
  }

  for (const signer of input.signers) {
    if (!fieldsSchema.signerRoles.includes(signer.role)) {
      throw new BadRequestError(`Signer role "${signer.role}" not defined in template`);
    }
  }
  assertRolesUnique(fieldsSchema.signerRoles);
  assertRolesUnique(input.signers.map((signer) => signer.role));
  assertEverySignerHasAField(input.signers, fieldsSchema);
  assertEveryFieldRoleHasASigner(input.signers, fieldsSchema);
  assertNotPastExpiry(input.expiresAt);

  const scoped = createScopedClient(communityId);
  const submissionExternalId = input.requestKey
    ? externalIdForRequestKey(communityId, userId, input.requestKey)
    : generateExternalId();

  // The request, its signers and the first event are one fact: a request with no
  // signers can never be completed or cancelled by anyone who finds it. Emails go
  // out after the commit, so a signer is never invited to a request that rolled back.
  let created: { submission: EsignSubmissionRecord; signerRecords: EsignSignerRecord[] };
  try {
    created = await scoped.transaction(async (tx) => {
      const subRows = await tx.insert(esignSubmissions, {
        communityId,
        templateId: input.templateId ?? null,
        // Capture what this request is being sent with. The signing page reads the
        // snapshot, so a later template edit cannot change the document under the
        // people signing it — and a request with no template has nowhere else to
        // read its layout from.
        fieldsSchema,
        sourceDocumentPath,
        externalId: submissionExternalId,
        status: 'pending',
        signingOrder: input.signingOrder,
        sendEmail: input.sendEmail,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        // A one-off has no template to name it, so the document's own name is its title.
        messageSubject: input.messageSubject ?? (template ? null : documentName),
        messageBody: input.messageBody ?? null,
        linkedDocumentId: input.linkedDocumentId ?? null,
        createdBy: userId,
      });
      const row = subRows[0] as EsignSubmissionRecord;

      const signerValues = input.signers.map((signerInput) => ({
        communityId,
        submissionId: row.id,
        externalId: generateExternalId(),
        userId: signerInput.userId ?? null,
        email: signerInput.email,
        name: signerInput.name,
        role: signerInput.role,
        slug: generateSigningSlug(),
        sortOrder: signerInput.sortOrder,
        status: 'pending' as const,
        prefilledFields: signerInput.prefilledFields ?? null,
      }));

      const records = (await tx.insert(esignSigners, signerValues)) as EsignSignerRecord[];

      await tx.insert(esignEvents, {
        communityId,
        submissionId: row.id,
        eventType: 'created',
        eventData: { templateName: documentName, signerCount: records.length },
      });

      // The audit row commits with the request it records. Written after the
      // commit instead, a failure here would leave a request that exists with
      // no record, and a repeat press would then find it and say nothing.
      await tx.logAudit({
        userId,
        action: 'esign_submission_created',
        resourceType: 'esign_submission',
        resourceId: String(row.id),
        newValues: { ...row, signerCount: records.length },
        metadata: { requestId: requestId ?? null },
      });

      return { submission: row, signerRecords: records };
    });
  } catch (error) {
    // The same key again: the first press already made this request. Hand it
    // back with no email, event or audit row of its own.
    if (input.requestKey && isNamedUniqueViolation(error, EXTERNAL_ID_CONSTRAINT)) {
      const existing = await loadOwnRequest(communityId, userId, submissionExternalId);
      if (existing) {
        return { submission: existing.submission, signers: existing.signers, delivery: null, replayed: true };
      }
      // The key was used, but the request it made is gone (deleted since).
      throw new ConflictError(
        'This request was already created and has since been removed. Reload the page and send it again.',
      );
    }
    throw error;
  }
  const { submission, signerRecords } = created;

  const delivery = await inviteNewRequest(communityId, submission, signerRecords, input.sendEmail, documentName);
  return { submission, signers: signerRecords, delivery, replayed: false };
}

/**
 * The request this person already made with this key, if any. The send route
 * asks before it checks the document, so a repeat press costs no PDF read and
 * answers the same way a lost response would have.
 */
export async function findReplayedSubmission(
  communityId: number,
  userId: string,
  requestKey: string,
): Promise<{ submission: EsignSubmissionRecord; signers: EsignSignerRecord[] } | null> {
  return loadOwnRequest(communityId, userId, externalIdForRequestKey(communityId, userId, requestKey));
}

async function loadOwnRequest(
  communityId: number,
  userId: string,
  externalId: string,
): Promise<{ submission: EsignSubmissionRecord; signers: EsignSignerRecord[] } | null> {
  const scoped = createScopedClient(communityId);
  const rows = (await scoped.selectFrom(
    esignSubmissions,
    {},
    and(eq(esignSubmissions.externalId, externalId), eq(esignSubmissions.createdBy, userId)),
  )) as EsignSubmissionRecord[];
  if (rows.length === 0) return null;
  const signers = (await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, rows[0]!.id),
  )) as EsignSignerRecord[];
  return { submission: rows[0]!, signers };
}

/** Invite the signers whose turn it is, once, and report how it went. */
async function inviteNewRequest(
  communityId: number,
  submission: EsignSubmissionRecord,
  signers: EsignSignerRecord[],
  requested: boolean,
  documentName: string,
): Promise<SubmissionDelivery> {
  if (!requested) return { requested: false, sent: 0, waiting: 0, failed: [] };

  const inviteIds = signers
    .filter((signer) => findBlockingPriorSigner(submission.signingOrder, signers, signer) === null)
    .map((signer) => signer.id);
  const outcomes = await sendInvitations({
    communityId,
    submission,
    signers,
    inviteIds,
    kind: 'created',
    documentName: submission.messageSubject ?? documentName,
  });
  return {
    requested: true,
    sent: outcomes.filter((outcome) => outcome.sent).length,
    waiting: signers.length - inviteIds.length,
    failed: outcomes
      .filter((outcome) => !outcome.sent)
      .map((outcome) => {
        const signer = signers.find((candidate) => candidate.id === outcome.signerId);
        return { signerId: outcome.signerId, name: signer?.name?.trim() || signer?.email || 'A signer' };
      }),
  };
}

/** Newest first: ids only grow, so this is also creation order, reversed. */
function newestFirst<T extends { id: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.id - a.id);
}

export async function listSubmissions(
  communityId: number,
  filters?: { status?: EsignSubmissionStatus },
): Promise<EsignSubmissionRecord[]> {
  const scoped = createScopedClient(communityId);

  // 'expired' and 'pending' are computed from 'pending' rows in the DB.
  if (filters?.status === 'expired' || filters?.status === 'pending') {
    const rows = (await scoped.selectFrom(
      esignSubmissions,
      {},
      eq(esignSubmissions.status, 'pending'),
    )) as EsignSubmissionRecord[];
    return newestFirst(
      rows
        .map((row) => withEffectiveStatus(row))
        .filter((row) => row.effectiveStatus === filters.status),
    );
  }

  // Stored statuses — push directly to SQL
  if (filters?.status) {
    const rows = (await scoped.selectFrom(
      esignSubmissions,
      {},
      eq(esignSubmissions.status, filters.status),
    )) as EsignSubmissionRecord[];
    return newestFirst(rows.map((row) => withEffectiveStatus(row)));
  }

  // No filter — fetch all, compute effectiveStatus
  const rows = (await scoped.selectFrom(esignSubmissions, {})) as EsignSubmissionRecord[];
  return newestFirst(rows.map((row) => withEffectiveStatus(row)));
}

/**
 * A signer as the E-Sign screen sees one.
 *
 * Deliberately NOT the raw row. `esign_signers.signed_values` holds what each
 * person entered, and for a signature field that is a base64 PNG of their
 * actual handwriting (see `esign-pdf-service.ts`, which decodes it to embed in
 * the PDF). The screen renders none of it, so it does not travel.
 */
export interface EsignListSigner {
  id: number;
  userId: string | null;
  name: string | null;
  email: string;
  role: string;
  status: string;
  sortOrder: number;
  slug: string | null;
  completedAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
}

export interface EsignSubmissionListRow extends EsignSubmissionRecord {
  /** Null for a one-off send, which has no template to name. */
  templateName: string | null;
  signers: EsignListSigner[];
}

function toListSigner(row: EsignSignerRecord): EsignListSigner {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    sortOrder: row.sortOrder,
    slug: row.slug ?? null,
    completedAt: row.completedAt ?? null,
    lastReminderAt: row.lastReminderAt ?? null,
    reminderCount: row.reminderCount ?? 0,
  };
}

/**
 * The submissions list with every signer attached, plus the template's name.
 *
 * The E-Sign screen needs all of it before a row is expanded: the progress
 * column, the status counts, the Waiting-on view and its tab badge, and a text
 * filter that matches on a signer's name or email. Fetching signers per row on
 * expand would answer none of those.
 *
 * Two queries regardless of how many submissions come back — one for the
 * signers, one for the template names. Never one per row.
 */
export async function listSubmissionsWithSigners(
  communityId: number,
  filters?: { status?: EsignSubmissionStatus },
): Promise<EsignSubmissionListRow[]> {
  const submissions = await listSubmissions(communityId, filters);
  if (submissions.length === 0) {
    // drizzle rejects `inArray(col, [])`, and there is nothing to look up.
    return [];
  }

  const scoped = createScopedClient(communityId);

  const signerRows = (await scoped.selectFrom(
    esignSigners,
    {},
    inArray(
      esignSigners.submissionId,
      submissions.map((s) => s.id),
    ),
  )) as EsignSignerRecord[];

  const signersBySubmission = new Map<number, EsignListSigner[]>();
  for (const row of signerRows) {
    const list = signersBySubmission.get(row.submissionId) ?? [];
    list.push(toListSigner(row));
    signersBySubmission.set(row.submissionId, list);
  }
  for (const list of signersBySubmission.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  const templateIds = [
    ...new Set(
      submissions
        .map((s) => s.templateId)
        .filter((id): id is number => typeof id === 'number'),
    ),
  ];

  const namesByTemplate = new Map<number, string>();
  if (templateIds.length > 0) {
    const templateRows = (await scoped.selectFrom(
      esignTemplates,
      {},
      inArray(esignTemplates.id, templateIds),
    )) as EsignTemplateRecord[];
    for (const row of templateRows) {
      namesByTemplate.set(row.id, row.name);
    }
  }

  return submissions.map((submission) => ({
    ...submission,
    templateName:
      submission.templateId == null
        ? null
        : namesByTemplate.get(submission.templateId) ?? null,
    signers: signersBySubmission.get(submission.id) ?? [],
  }));
}

export async function getSubmission(
  communityId: number,
  submissionId: number,
): Promise<{
  submission: EsignSubmissionRecord;
  signers: EsignSignerRecord[];
  events: EsignEventRecord[];
}> {
  const scoped = createScopedClient(communityId);

  const subRows = await scoped.selectFrom(
    esignSubmissions,
    {},
    eq(esignSubmissions.id, submissionId),
  );
  if (subRows.length === 0) {
    throw new NotFoundError('Submission not found');
  }
  const submission = withEffectiveStatus(subRows[0] as EsignSubmissionRecord);

  const signerRows = (await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, submissionId),
  )) as EsignSignerRecord[];

  const eventRows = await scoped.selectFrom(
    esignEvents,
    {},
    eq(esignEvents.submissionId, submissionId),
  );

  return {
    submission,
    signers: signerRows.map((signer) => ({
      ...signer,
      lastReminderAt: signer.lastReminderAt ?? null,
      reminderCount: signer.reminderCount ?? 0,
    })),
    events: eventRows as EsignEventRecord[],
  };
}

/**
 * A request can be cancelled while it is open, and also when it can never
 * finish on its own: finalizing failed, or a worker died mid-way and left it
 * `processing` for over two minutes. Without that exit a request stuck there
 * could only be retried, never closed.
 */
function canBeCancelled(submission: Pick<EsignSubmissionRecord, 'status' | 'effectiveStatus' | 'updatedAt'>): boolean {
  if (submission.effectiveStatus === 'pending' || submission.status === 'processing_failed') return true;
  return (
    submission.status === 'processing' &&
    new Date(submission.updatedAt).getTime() < Date.now() - STALE_PROCESSING_MS
  );
}

const NOT_CANCELLABLE_MESSAGE =
  'Only open requests, or ones that could not be finished, can be canceled';

export async function cancelSubmission(
  communityId: number,
  userId: string,
  submissionId: number,
  requestId?: string | null,
): Promise<void> {
  const { submission } = await getSubmission(communityId, submissionId);

  if (!canBeCancelled(submission)) {
    throw new UnprocessableEntityError(NOT_CANCELLABLE_MESSAGE);
  }

  const scoped = createScopedClient(communityId);
  // Conditional on the status read above still holding, in one transaction with
  // its event: a signer who finished or declined first wins, a finalization
  // that completed first wins, and this call is refused.
  const signers = await scoped.transaction(async (tx) => {
    const cancelled = await tx.update(
      esignSubmissions,
      { status: 'cancelled', updatedAt: new Date() },
      and(
        eq(esignSubmissions.id, submissionId),
        or(
          eq(esignSubmissions.status, 'pending'),
          eq(esignSubmissions.status, 'processing_failed'),
          and(
            eq(esignSubmissions.status, 'processing'),
            lt(esignSubmissions.updatedAt, new Date(Date.now() - STALE_PROCESSING_MS)),
          ),
        ),
      ),
    );
    if (cancelled.length === 0) {
      throw new UnprocessableEntityError(NOT_CANCELLABLE_MESSAGE);
    }

    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      eventType: 'cancelled',
      eventData: { cancelledBy: userId },
    });

    await tx.logAudit({
      userId,
      action: 'esign_submission_cancelled',
      resourceType: 'esign_submission',
      resourceId: String(submissionId),
      metadata: { requestId: requestId ?? null },
    });

    // Read after the status change: the submission row is locked until this
    // commits, so no signer can finish between this read and the notice.
    return (await tx.selectFrom(
      esignSigners,
      {},
      eq(esignSigners.submissionId, submissionId),
    )) as EsignSignerRecord[];
  });

  await notifyCanceled({ communityId, submission, signers });
}

export async function sendReminder(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  requestId?: string | null,
): Promise<void> {
  const scoped = createScopedClient(communityId);

  const signerRows = await scoped.selectFrom(
    esignSigners,
    {},
    and(eq(esignSigners.id, signerId), eq(esignSigners.submissionId, submissionId)),
  );
  if (signerRows.length === 0) {
    throw new NotFoundError('Signer not found');
  }

  const signer = signerRows[0] as EsignSignerRecord;
  const { submission, signers } = await getSubmission(communityId, submissionId);
  const template =
    submission.templateId != null
      ? await getTemplate(communityId, submission.templateId)
      : null;

  if (signer.status !== 'pending' && signer.status !== 'opened') {
    throw new UnprocessableEntityError('Can only send reminders to pending or opened signers');
  }
  if (signer.reminderCount >= ESIGN_MAX_REMINDERS) {
    throw new UnprocessableEntityError(
      `Maximum of ${ESIGN_MAX_REMINDERS} reminders reached for this signer`,
    );
  }

  if (submission.effectiveStatus !== 'pending') {
    throw new UnprocessableEntityError('Can only send reminders for pending submissions');
  }
  if (!signer.slug) {
    throw new UnprocessableEntityError('Signer does not have a public signing link');
  }

  if (submission.signingOrder === 'sequential') {
    const blockedByPriorSigner = signers.some(
      (candidate) =>
        candidate.id !== signer.id &&
        candidate.sortOrder < signer.sortOrder &&
        candidate.status !== 'completed',
    );

    if (blockedByPriorSigner) {
      throw new UnprocessableEntityError(
        'Can only send reminders to signers whose turn is currently active',
      );
    }
  }

  const communityRows = (await scoped.selectFrom(
    communities,
    {},
    eq(communities.id, communityId),
  )) as Array<{ name?: string | null; timezone?: string | null }>;
  const community = communityRows[0] ?? null;
  // A one-off send has no template, so its subject line is the document name.
  const documentName =
    submission.messageSubject ?? template?.name ?? 'Document for signature';
  const signingUrl = buildSigningUrl(submission.externalId, signer.slug);
  const reminderNumber = signer.reminderCount + 1;
  const sender = await resolveRequestSender(communityId, submission.createdBy).catch((error) => {
    console.error('[esign-service] could not resolve the sender for a reminder', {
      error: formatErrorForLog(error),
    });
    return null;
  });

  // A reminder that did not go out is not counted: the manager would see a
  // reminder in the history that the signer never received.
  const sent = await sendWithDeadline({
    to: signer.email,
    subject: cleanSubject(`Reminder: Signature needed for ${documentName}`),
    category: 'transactional',
    ...(sender ? { replyTo: sender.email } : {}),
    react: EsignReminderEmail({
      branding: {
        communityName: community?.name ?? 'PropertyPro',
      },
      signerName: signer.name ?? signer.email,
      documentName,
      signingUrl,
      reminderNumber,
      expiresAt: formatReminderExpiresAt(
        submission.expiresAt,
        community?.timezone ?? undefined,
      ),
      signers: toEmailSigningOrder(signers, signer.id, submission.signingOrder, community?.timezone),
      senderName: sender?.isRequester ? sender.name : undefined,
      contact: sender ? { name: sender.name, email: sender.email } : undefined,
    }),
  });
  if (!sent) {
    throw new AppError(
      'The reminder could not be sent. Nothing was counted. Try again in a moment.',
      502,
      'ESIGN_REMINDER_NOT_SENT',
    );
  }

  await scoped.update(
    esignSigners,
    {
      reminderCount: reminderNumber,
      lastReminderAt: new Date(),
      updatedAt: new Date(),
    },
    eq(esignSigners.id, signerId),
  );

  await scoped.insert(esignEvents, {
    communityId,
    submissionId: signer.submissionId,
    signerId: signer.id,
    eventType: 'reminder_sent',
    eventData: { reminderNumber },
  });

  await logAuditEvent({
    userId,
    action: 'esign_reminder_sent',
    resourceType: 'esign_signer',
    resourceId: String(signerId),
    communityId,
    metadata: { reminderNumber, requestId: requestId ?? null },
  });
}
