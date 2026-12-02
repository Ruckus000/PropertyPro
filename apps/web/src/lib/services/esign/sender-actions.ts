/**
 * E-sign service: what the sender can do to a request that is already out.
 *
 * Fix a signer's name or address, send an invitation again, move the expiry,
 * ask for a code or let one person through without it, send a code, copy a
 * signer's link. Each of these changes who can read or sign, so each one is a
 * state change, its event row and its audit row in ONE transaction, with the
 * request row locked first and the signer row second. Email goes out only after
 * the commit. Every refusal is judged on the rows read under that lock, never on
 * what the screen last showed.
 */
import { z } from 'zod';
import { communities, createScopedClient, esignEvents, esignSigners, esignSubmissions, logAuditEvent } from '@propertypro/db';
import { and, eq, inArray, isNull, or } from '@propertypro/db/filters';
import { AppError, BadRequestError, NotFoundError, UnprocessableEntityError, ValidationError } from '@/lib/api/errors';
import { invitationFailed, sinceLastNewLink } from '@/lib/esign/event-labels';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import { NO_CODE, issueCode, needsCode } from './access';
import { buildSigningUrl, generateSigningSlug, withEffectiveStatus } from './helpers';
import { requestDocumentName, sendInvitations } from './notifications';
import { signedCopyState } from './signed-copy';
import { cleanSignerText } from './text';
import { type EsignEventRecord, type EsignSignerRecord, type EsignSubmissionRecord } from './types';

type Tx = ReturnType<typeof createScopedClient>;
type Submission = EsignSubmissionRecord & { effectiveStatus: NonNullable<EsignSubmissionRecord['effectiveStatus']> };

/**
 * Strong enough that two changes to one row wait for each other, and no
 * stronger: every event row takes a key-share lock on the request, which a full
 * `FOR UPDATE` would block, and a signer entering a code holds their own row
 * while writing one. That pair deadlocks.
 */
const LOCK = 'no key update' as const;

const DAY_MS = 24 * 60 * 60 * 1000;
/** The furthest ahead an expiry may be moved. */
const MAX_EXPIRY_DAYS = 365;
/** The shortest time between two attempts to send the same invitation again. */
const RESEND_INVITATION_SECONDS = 60;
const MAX_NAME_CHARS = 200;
const MAX_REASON_CHARS = 300;

const REQUEST_NOT_FOUND = 'We could not find this request.';
const NOT_OPEN = 'This request is no longer open, so nothing was changed.';
const ALREADY_SIGNED = 'They have already signed.';
const NOT_THEIR_TURN = 'It is not their turn yet. They are emailed when it is.';

const emailSchema = z.string().email().max(254);

// ---------------------------------------------------------------------------
// Reading what the action is judged on
// ---------------------------------------------------------------------------

function isOpenSigner(signer: Pick<EsignSignerRecord, 'status'>): boolean {
  return signer.status === 'pending' || signer.status === 'opened';
}

function assertOpenRequest(submission: Submission): void {
  if (submission.status !== 'pending' || submission.effectiveStatus !== 'pending') {
    throw new UnprocessableEntityError(NOT_OPEN);
  }
}

function assertOpenSigner(signer: Pick<EsignSignerRecord, 'status'>): void {
  if (isOpenSigner(signer)) return;
  throw new UnprocessableEntityError(
    signer.status === 'completed' ? ALREADY_SIGNED : 'This signer is no longer waiting to sign.',
  );
}

/** Both rows, locked, submission first. */
async function lockPair(
  tx: Tx,
  submissionId: number,
  signerId: number,
): Promise<{ submission: Submission; signer: EsignSignerRecord }> {
  const subRows = (await tx
    .selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId))
    .for(LOCK)) as unknown[];
  if (subRows.length === 0) throw new NotFoundError(REQUEST_NOT_FOUND);
  const signerRows = (await tx
    .selectFrom(esignSigners, {}, and(eq(esignSigners.id, signerId), eq(esignSigners.submissionId, submissionId)))
    .for(LOCK)) as unknown[];
  if (signerRows.length === 0) throw new NotFoundError('Signer not found');
  return {
    submission: withEffectiveStatus(subRows[0] as EsignSubmissionRecord) as Submission,
    signer: signerRows[0] as EsignSignerRecord,
  };
}

/** The same two rows without a lock, plus every signer, for the actions that send email before they write. */
async function readPair(
  communityId: number,
  submissionId: number,
  signerId: number,
): Promise<{ submission: Submission; signer: EsignSignerRecord; signers: EsignSignerRecord[] }> {
  const scoped = createScopedClient(communityId);
  const subRows = (await scoped.selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId))) as unknown[];
  if (subRows.length === 0) throw new NotFoundError(REQUEST_NOT_FOUND);
  const signers = (await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, submissionId),
  )) as EsignSignerRecord[];
  const signer = signers.find((candidate) => candidate.id === signerId);
  if (!signer) throw new NotFoundError('Signer not found');
  return { submission: withEffectiveStatus(subRows[0] as EsignSubmissionRecord) as Submission, signer, signers };
}

async function assertTheirTurn(tx: Tx, submission: Submission, signer: EsignSignerRecord): Promise<void> {
  const siblings = (await tx.selectFrom(
    esignSigners,
    { id: esignSigners.id, sortOrder: esignSigners.sortOrder, status: esignSigners.status },
    eq(esignSigners.submissionId, submission.id),
  )) as Array<{ id: number; sortOrder: number; status: string }>;
  if (findBlockingPriorSigner(submission.signingOrder, siblings, signer) !== null) {
    throw new UnprocessableEntityError(NOT_THEIR_TURN);
  }
}

/**
 * Signed, and the copy is there for them to download. The code guards the copy
 * as well, so someone locked out of it still needs the sender's help.
 */
function mayDownloadCopy(submission: Submission, signer: EsignSignerRecord): boolean {
  return signedCopyState({ submission, signer }).state === 'available';
}

function assertTheirTurnFrom(submission: Submission, signers: EsignSignerRecord[], signer: EsignSignerRecord): void {
  if (findBlockingPriorSigner(submission.signingOrder, signers, signer) !== null) {
    throw new UnprocessableEntityError(NOT_THEIR_TURN);
  }
}

// ---------------------------------------------------------------------------
// Fix a signer
// ---------------------------------------------------------------------------

/**
 * Correct a signer's name or address. A new address is a new person as far as
 * the link goes: the old link stops working, the code and every counter start
 * over, and the person is no longer tied to an account that belonged to the old
 * address. A name alone keeps the link. Nobody at the old address is emailed.
 */
export async function correctSigner(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  input: { name?: string; email?: string },
  requestId?: string | null,
): Promise<{ emailed: boolean | null }> {
  const name = input.name === undefined ? undefined : cleanSignerText(input.name);
  if (name !== undefined && (name.length < 1 || name.length > MAX_NAME_CHARS)) {
    throw new ValidationError(`Enter a name of 1 to ${MAX_NAME_CHARS} characters.`);
  }
  const email = input.email === undefined ? undefined : input.email.trim().toLowerCase();
  if (email !== undefined && !emailSchema.safeParse(email).success) {
    throw new ValidationError('Enter a valid email address.');
  }
  if (name === undefined && email === undefined) throw new BadRequestError('Enter a new name or email address.');

  const scoped = createScopedClient(communityId);
  const result = await scoped.transaction(async (tx) => {
    const { submission, signer } = await lockPair(tx, submissionId, signerId);
    assertOpenRequest(submission);
    assertOpenSigner(signer);

    const emailChanged = email !== undefined && email !== signer.email.trim().toLowerCase();
    const nameChanged = name !== undefined && name !== (signer.name ?? '');
    if (!emailChanged && !nameChanged) throw new UnprocessableEntityError('Nothing was changed.');

    const values: Record<string, unknown> = { updatedAt: new Date() };
    if (nameChanged) values.name = name;
    if (emailChanged) {
      Object.assign(values, {
        email,
        slug: generateSigningSlug(),
        status: 'pending',
        openedAt: null,
        userId: null,
        reminderCount: 0,
        lastReminderAt: null,
        codeWaivedAt: null,
        ...NO_CODE,
      });
    }
    // A signature that committed first leaves no row to update.
    const updated = await tx.update(
      esignSigners,
      values,
      and(eq(esignSigners.id, signerId), or(eq(esignSigners.status, 'pending'), eq(esignSigners.status, 'opened'))),
    );
    if (updated.length === 0) throw new UnprocessableEntityError(ALREADY_SIGNED);

    const from = { name: signer.name, email: signer.email };
    const to = { name: nameChanged ? name : signer.name, email: emailChanged ? email : signer.email };
    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      signerId,
      eventType: 'signer_corrected',
      eventData: { by: userId, from, to, newLink: emailChanged },
    });
    await tx.logAudit({
      userId,
      action: 'esign_signer_corrected',
      resourceType: 'esign_signer',
      resourceId: String(signerId),
      // Which fields, not their values: the addresses are kept once, on the request's own history.
      metadata: { requestId: requestId ?? null, submissionId, nameChanged, emailChanged },
    });
    return { submission, emailChanged };
  });

  if (!result.emailChanged || !result.submission.sendEmail) return { emailed: null };
  const { signers, signer } = await readPair(communityId, submissionId, signerId);
  if (findBlockingPriorSigner(result.submission.signingOrder, signers, signer) !== null) return { emailed: null };
  const outcomes = await sendInvitations({
    communityId,
    submission: result.submission,
    signers,
    inviteIds: [signerId],
    kind: 'corrected',
  });
  return { emailed: outcomes.find((outcome) => outcome.signerId === signerId)?.sent === true };
}

// ---------------------------------------------------------------------------
// Send an invitation again
// ---------------------------------------------------------------------------

const INVITATION_EVENTS = ['invitation_sent', 'invitation_failed', 'reminder_sent', 'signer_corrected'];

/**
 * The invitation again, for a signer whose last invitation failed or who never
 * had one. Anyone else is reminded, not re-invited.
 *
 * ponytail: the 60 second wait is read, not locked, so two clicks in the same
 * instant can both send. Trigger: a signer reports two identical invitations.
 */
export async function resendInvitation(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  requestId?: string | null,
): Promise<void> {
  const { submission, signer, signers } = await readPair(communityId, submissionId, signerId);
  assertOpenRequest(submission);
  assertOpenSigner(signer);
  assertTheirTurnFrom(submission, signers, signer);
  if (!submission.sendEmail) {
    throw new UnprocessableEntityError(
      'This request does not send email, so there is no invitation to send again. Copy their link or send a reminder.',
    );
  }

  const history = (await createScopedClient(communityId).selectFrom(
    esignEvents,
    {},
    and(eq(esignEvents.signerId, signerId), inArray(esignEvents.eventType, INVITATION_EVENTS)),
  )) as EsignEventRecord[];
  // What went to an address that has since been replaced says nothing about this one.
  const events = sinceLastNewLink(signerId, history);
  if (events.length > 0 && !invitationFailed(signerId, events)) {
    throw new UnprocessableEntityError('Their invitation was sent. Use Send Reminder to nudge them.');
  }
  const lastAttempt = Math.max(0, ...events.map((event) => new Date(event.createdAt).getTime()));
  if (Date.now() - lastAttempt < RESEND_INVITATION_SECONDS * 1000) {
    throw new UnprocessableEntityError('We just tried to send their invitation. Try again in a minute.');
  }

  const outcomes = await sendInvitations({
    communityId,
    submission,
    signers,
    inviteIds: [signerId],
    kind: 'resent',
  });
  if (outcomes.find((outcome) => outcome.signerId === signerId)?.sent !== true) {
    throw new AppError(
      'The invitation could not be sent. Try again in a moment, or copy their link.',
      502,
      'ESIGN_INVITATION_NOT_SENT',
    );
  }
  await logAuditEvent({
    userId,
    action: 'esign_invitation_resent',
    resourceType: 'esign_signer',
    resourceId: String(signerId),
    communityId,
    metadata: { requestId: requestId ?? null, submissionId },
  });
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/**
 * Move, set or clear the expiry of a request that is still open to be
 * finished, including one that has run out. Moving a run-out request into the
 * future opens it again, and the signers whose turn it is are emailed.
 */
export async function changeExpiry(
  communityId: number,
  userId: string,
  submissionId: number,
  expiresAt: Date | null,
  requestId?: string | null,
): Promise<void> {
  const now = Date.now();
  if (expiresAt !== null) {
    if (expiresAt.getTime() <= now) throw new UnprocessableEntityError('Choose a date in the future.');
    if (expiresAt.getTime() > now + MAX_EXPIRY_DAYS * DAY_MS) {
      throw new UnprocessableEntityError('Choose a date within the next year.');
    }
  }

  const scoped = createScopedClient(communityId);
  const result = await scoped.transaction(async (tx) => {
    const subRows = (await tx
      .selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId))
      .for(LOCK)) as unknown[];
    if (subRows.length === 0) throw new NotFoundError(REQUEST_NOT_FOUND);
    const submission = subRows[0] as EsignSubmissionRecord;
    // Stored pending covers a request that ran out: that is the one to reopen.
    if (submission.status !== 'pending') throw new UnprocessableEntityError(NOT_OPEN);

    const unsigned = (await tx.selectFrom(
      esignSigners,
      { id: esignSigners.id, status: esignSigners.status },
      eq(esignSigners.submissionId, submissionId),
    )) as Array<{ status: string }>;
    if (!unsigned.some(isOpenSigner)) throw new UnprocessableEntityError('Everyone has already signed.');

    const from = submission.expiresAt ? new Date(submission.expiresAt) : null;
    if ((from?.getTime() ?? null) === (expiresAt?.getTime() ?? null)) return null;

    const updated = await tx.update(
      esignSubmissions,
      { expiresAt, updatedAt: new Date() },
      and(eq(esignSubmissions.id, submissionId), eq(esignSubmissions.status, 'pending')),
    );
    if (updated.length === 0) throw new UnprocessableEntityError(NOT_OPEN);

    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      eventType: 'expiry_changed',
      eventData: { by: userId, from: from?.toISOString() ?? null, to: expiresAt?.toISOString() ?? null },
    });
    await tx.logAudit({
      userId,
      action: 'esign_expiry_changed',
      resourceType: 'esign_submission',
      resourceId: String(submissionId),
      oldValues: { expiresAt: from?.toISOString() ?? null },
      newValues: { expiresAt: expiresAt?.toISOString() ?? null },
      metadata: { requestId: requestId ?? null },
    });
    const wasExpired = from !== null && from.getTime() < now;
    return { submission: { ...submission, expiresAt } as EsignSubmissionRecord, reopened: wasExpired };
  });

  if (!result?.reopened || !result.submission.sendEmail) return;
  const signers = (await scoped.selectFrom(
    esignSigners,
    {},
    eq(esignSigners.submissionId, submissionId),
  )) as EsignSignerRecord[];
  const inviteIds = signers
    .filter((signer) => isOpenSigner(signer) && findBlockingPriorSigner(result.submission.signingOrder, signers, signer) === null)
    .map((signer) => signer.id);
  if (inviteIds.length === 0) return;
  await sendInvitations({ communityId, submission: result.submission, signers, inviteIds, kind: 'reopened' });
}

// ---------------------------------------------------------------------------
// The emailed code
// ---------------------------------------------------------------------------

/** Ask every signer for a code, or stop asking. Nothing is recorded when nothing changes. */
export async function setCodeRequired(
  communityId: number,
  userId: string,
  submissionId: number,
  on: boolean,
  requestId?: string | null,
): Promise<void> {
  await createScopedClient(communityId).transaction(async (tx) => {
    const subRows = (await tx
      .selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId))
      .for(LOCK)) as unknown[];
    if (subRows.length === 0) throw new NotFoundError(REQUEST_NOT_FOUND);
    const submission = withEffectiveStatus(subRows[0] as EsignSubmissionRecord) as Submission;
    assertOpenRequest(submission);
    if ((submission.requireCode === true) === on) return;

    const updated = await tx.update(
      esignSubmissions,
      { requireCode: on, updatedAt: new Date() },
      and(eq(esignSubmissions.id, submissionId), eq(esignSubmissions.status, 'pending')),
    );
    if (updated.length === 0) throw new UnprocessableEntityError(NOT_OPEN);

    // The code is asked of people who have not signed. Someone who already
    // signed from their link keeps it for their copy: they may never have had a
    // mailbox we can reach. Anyone who entered a code holds a token and is left.
    if (on) {
      await tx.update(
        esignSigners,
        { codeWaivedAt: new Date() },
        and(
          eq(esignSigners.submissionId, submissionId),
          eq(esignSigners.status, 'completed'),
          isNull(esignSigners.accessTokenHash),
        ),
      );
    }

    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      eventType: on ? 'code_required' : 'code_not_required',
      eventData: { by: userId },
    });
    await tx.logAudit({
      userId,
      action: on ? 'esign_code_required' : 'esign_code_not_required',
      resourceType: 'esign_submission',
      resourceId: String(submissionId),
      metadata: { requestId: requestId ?? null },
    });
  });
}

/**
 * Let one signer in without a code (and say why), or take that back. Letting
 * someone through also voids any code or access they were holding.
 */
export async function waiveCode(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  on: boolean,
  reason?: string | null,
  requestId?: string | null,
): Promise<void> {
  // Cut by character, never through the middle of one: half an emoji is not storable text.
  const cleaned =
    Array.from(reason ? cleanSignerText(reason) : '').slice(0, MAX_REASON_CHARS).join('').trim() || null;
  await createScopedClient(communityId).transaction(async (tx) => {
    const { submission, signer } = await lockPair(tx, submissionId, signerId);
    if (!mayDownloadCopy(submission, signer)) {
      assertOpenRequest(submission);
      assertOpenSigner(signer);
    }
    if (submission.requireCode !== true) throw new UnprocessableEntityError('This request does not ask for a code.');
    if (Boolean(signer.codeWaivedAt) === on) return;

    const updated = await tx.update(
      esignSigners,
      on ? { codeWaivedAt: new Date(), ...NO_CODE, updatedAt: new Date() } : { codeWaivedAt: null, updatedAt: new Date() },
      and(eq(esignSigners.id, signerId), eq(esignSigners.status, signer.status)),
    );
    if (updated.length === 0) throw new UnprocessableEntityError(ALREADY_SIGNED);

    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      signerId,
      eventType: on ? 'code_waived' : 'code_waiver_removed',
      eventData: on ? { by: userId, reason: cleaned } : { by: userId },
    });
    await tx.logAudit({
      userId,
      action: on ? 'esign_code_waived' : 'esign_code_waiver_removed',
      resourceType: 'esign_signer',
      resourceId: String(signerId),
      metadata: { requestId: requestId ?? null, submissionId, ...(on ? { reason: cleaned } : {}) },
    });
  });
}

/**
 * Send the signer a fresh code. A manager's send clears the signer's counters
 * and any lockout, which is the way back in for someone who used their tries.
 */
export async function resendCode(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  requestId?: string | null,
): Promise<{ sentTo: string }> {
  const { submission, signer, signers } = await readPair(communityId, submissionId, signerId);
  const forCopy = mayDownloadCopy(submission, signer);
  if (!forCopy) assertOpenRequest(submission);
  if (submission.requireCode !== true) throw new UnprocessableEntityError('This request does not ask for a code.');
  if (!needsCode(submission, signer)) {
    throw new UnprocessableEntityError('They were let in without a code, so there is none to send.');
  }
  if (!forCopy) {
    assertOpenSigner(signer);
    assertTheirTurnFrom(submission, signers, signer);
  }

  const scoped = createScopedClient(communityId);
  const [communityRows, documentName] = await Promise.all([
    scoped.selectFrom(communities, { name: communities.name }, eq(communities.id, communityId)) as unknown as Promise<
      Array<{ name: string | null }>
    >,
    requestDocumentName(communityId, submission),
  ]);
  const sent = await issueCode(
    signer,
    { communityName: communityRows[0]?.name ?? 'PropertyPro', documentName },
    { kind: 'manager', userId },
    // The row may have changed between the read above and the lock.
    (fresh) => {
      if (!needsCode(submission, fresh) || !(forCopy || isOpenSigner(fresh))) {
        throw new UnprocessableEntityError('This signer can no longer be sent a code. Reload the page.');
      }
    },
  );
  await logAuditEvent({
    userId,
    action: 'esign_code_resent',
    resourceType: 'esign_signer',
    resourceId: String(signerId),
    communityId,
    metadata: { requestId: requestId ?? null, submissionId },
  });
  return sent;
}

// ---------------------------------------------------------------------------
// The link
// ---------------------------------------------------------------------------

/**
 * A signer's signing link, for the manager to copy. The link is a credential,
 * so the reveal is recorded first and is the only way to it: if the record
 * cannot be written, no link is returned.
 */
export async function revealLink(
  communityId: number,
  userId: string,
  submissionId: number,
  signerId: number,
  requestId?: string | null,
): Promise<{ url: string }> {
  return createScopedClient(communityId).transaction(async (tx) => {
    const { submission, signer } = await lockPair(tx, submissionId, signerId);
    assertOpenRequest(submission);
    assertOpenSigner(signer);
    await assertTheirTurn(tx, submission, signer);
    if (!signer.slug) throw new UnprocessableEntityError('This signer has no link to copy.');

    await tx.insert(esignEvents, {
      communityId,
      submissionId,
      signerId,
      eventType: 'link_revealed',
      eventData: { by: userId },
    });
    await tx.logAudit({
      userId,
      action: 'esign_link_revealed',
      resourceType: 'esign_signer',
      resourceId: String(signerId),
      metadata: { requestId: requestId ?? null, submissionId },
    });
    return { url: buildSigningUrl(submission.externalId, signer.slug) };
  });
}
