/**
 * E-sign service: every email a signature request sends, and the record of it.
 *
 * `submissions.ts`, `signing.ts` and `completion.ts` call this only AFTER their
 * own transaction has committed, and nothing in here throws: a mail problem must
 * never undo or delay a signature, a decline, a cancel or a send. Every send is
 * one batch inside one time budget (`NOTICE_BUDGET_MS`, lookups and recording
 * included; the provider gets at most `PROVIDER_BUDGET_MS` of it), and its
 * outcome is written as events so the request's history says who was told and
 * who was not.
 *
 * ponytail: an email is lost if the process dies between the commit and the
 * send; the manager's reminder is the recovery.
 * Trigger: a support report of a request with no invitation and no failure event.
 */
import type { ReactElement } from 'react';
import {
  EsignCompletedEmail,
  EsignInvitationEmail,
  EsignUpdateEmail,
  sendBulkEmail,
  sendEmail,
  type EsignContact,
  type SendEmailOptions,
} from '@propertypro/email';
import {
  communities,
  createScopedClient,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  userRoles,
  users,
} from '@propertypro/db';
import { eq, inArray, or } from '@propertypro/db/filters';
import { ESIGN_COPY_LINK_DAYS } from '@propertypro/shared';
import { getBaseUrl } from '@/lib/utils/url';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import { type EsignSignerRecord, type EsignSubmissionRecord } from './types';
import { buildSigningUrl, formatReminderExpiresAt, toEmailSigningOrder, withEffectiveStatus } from './helpers';
import { cleanSignerText } from './text';
import { logFailure } from './log';

/** Everything one notice does (lookups, the send, recording) must be over by now. */
export const NOTICE_BUDGET_MS = 10_000;

/**
 * The longest the provider gets inside that budget. What is left is for writing
 * the outcome, so a provider that never answers still leaves a record.
 */
export const PROVIDER_BUDGET_MS = 8_000;

/** How long after a request closed the sender's name and address are still shown to a signer. */
const CONTACT_VISIBLE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The longest subject line we write; mail providers refuse much longer ones. */
const MAX_SUBJECT_CHARS = 200;

// ---------------------------------------------------------------------------
// Who a reply reaches
// ---------------------------------------------------------------------------

export interface RequestSender {
  userId: string;
  name: string;
  email: string;
  /** This is the person who sent the request, not a manager standing in for them. */
  isRequester: boolean;
}

type Row = Record<string, unknown>;

const MANAGER_ROLES = new Set(['property_manager', 'root_manager']);

/**
 * The person who stands behind a request: the one who sent it while they are
 * still an active manager here, otherwise the community's current root manager,
 * otherwise nobody. A decline reason must never reach someone who has since
 * left, so a former manager is never returned.
 */
export async function resolveRequestSender(
  communityId: number,
  createdBy: string,
): Promise<RequestSender | null> {
  const scoped = createScopedClient(communityId);
  const roleRows = (await scoped.selectFrom(
    userRoles,
    {},
    or(eq(userRoles.userId, createdBy), eq(userRoles.role, 'root_manager')),
  )) as Row[];

  const candidates: string[] = [];
  const creator = roleRows.find((row) => row.userId === createdBy);
  if (creator && MANAGER_ROLES.has(String(creator.role))) candidates.push(createdBy);
  const root = roleRows.find((row) => row.role === 'root_manager');
  if (root && typeof root.userId === 'string' && !candidates.includes(root.userId)) {
    candidates.push(root.userId);
  }
  if (candidates.length === 0) return null;

  // The scoped client leaves out soft-deleted users, so a deleted account has
  // no row here and the next candidate is tried.
  const userRows = (await scoped.selectFrom(
    users,
    {},
    inArray(users.id, candidates),
  )) as Row[];
  for (const id of candidates) {
    const user = userRows.find((row) => row.id === id);
    const email = typeof user?.email === 'string' ? user.email.trim() : '';
    if (!user || !email) continue;
    const fullName = typeof user.fullName === 'string' ? user.fullName.trim() : '';
    return { userId: id, name: fullName || email, email, isRequester: id === createdBy };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Text and addresses
// ---------------------------------------------------------------------------

/**
 * A subject line: every run of white space and control characters becomes one
 * space (Resend refuses a newline), and the whole line is capped.
 */
export function cleanSubject(text: string): string {
  // Cut by character, not by UTF-16 unit, so an emoji is never split in two.
  return Array.from(text.replace(/[\s\p{Cc}]+/gu, ' ').trim()).slice(0, MAX_SUBJECT_CHARS).join('').trim();
}

function addressKey(email: string): string {
  return email.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// Context and delivery
// ---------------------------------------------------------------------------

type NoticeSubmission = Pick<
  EsignSubmissionRecord,
  'id' | 'externalId' | 'createdBy' | 'sendEmail' | 'messageSubject' | 'messageBody' | 'templateId' | 'signingOrder' | 'expiresAt'
> & { completedAt?: Date | null };

interface NoticeContext {
  communityName: string;
  timeZone: string | null;
  documentName: string;
  sender: RequestSender | null;
  /** Who the email says it is from: the person who sent the request, else the association. */
  fromName: string;
  contact: EsignContact | undefined;
  replyTo: string | undefined;
}

async function loadContext(
  communityId: number,
  submission: NoticeSubmission,
  documentName?: string,
): Promise<NoticeContext> {
  const scoped = createScopedClient(communityId);
  // A lookup that fails costs its detail, not the email: the community is then
  // named generically and, with nobody to reply to, the email carries no
  // Reply-To rather than not being sent at all.
  const [communityRows, sender, name] = await Promise.all([
    scoped
      .selectFrom(communities, {}, eq(communities.id, communityId))
      .then((rows) => rows as Row[])
      .catch(lookupFailed<Row[]>('community', [])),
    resolveRequestSender(communityId, submission.createdBy).catch(lookupFailed<RequestSender | null>('sender', null)),
    documentName !== undefined
      ? Promise.resolve(documentName)
      : requestDocumentName(communityId, submission).catch(lookupFailed('document name', 'Document for signature')),
  ]);
  const community = communityRows[0];
  const communityName = typeof community?.name === 'string' ? community.name : 'PropertyPro';
  return {
    communityName,
    timeZone: typeof community?.timezone === 'string' ? community.timezone : null,
    documentName: name,
    sender,
    // A manager standing in for someone who has left is who a reply reaches,
    // but the request was not theirs, so the message does not speak as them.
    fromName: sender?.isRequester ? sender.name : communityName,
    contact: sender ? { name: sender.name, email: sender.email } : undefined,
    replyTo: sender?.email,
  };
}

function lookupFailed<T>(what: string, fallback: T) {
  return (error: unknown): T => {
    logFailure(`[esign-notifications] could not look up the ${what}`, error);
    return fallback;
  };
}

/** What this request is called in mail: the sender's subject, else the template, else a plain label. */
export async function requestDocumentName(
  communityId: number,
  submission: Pick<EsignSubmissionRecord, 'messageSubject' | 'templateId'>,
): Promise<string> {
  const subject = submission.messageSubject?.trim();
  if (subject) return subject;
  if (submission.templateId != null) {
    const rows = (await createScopedClient(communityId).selectFrom(
      esignTemplates,
      {},
      eq(esignTemplates.id, submission.templateId),
    )) as Row[];
    if (typeof rows[0]?.name === 'string') return rows[0].name;
  }
  return 'Document for signature';
}

class EmailSendTimedOut extends Error {
  override name = 'EmailSendTimedOut';
}

/** Give a send `ms` to answer; a late or thrown answer is a failure. Never throws. */
async function withTimeout<T>(send: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      send,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new EmailSendTimedOut('Email send timed out')), ms);
      }),
    ]);
  } catch (error) {
    logFailure('[esign-notifications] email send failed', error);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** One email, for a reminder the manager asked for. True only when the provider accepted it. */
export async function sendWithDeadline(options: SendEmailOptions): Promise<boolean> {
  return (await withTimeout(sendEmail(options), NOTICE_BUDGET_MS)) !== null;
}

/** The time one notice has left. Once spent, nothing in it may start a send. */
interface Budget {
  spent: boolean;
  remainingMs: () => number;
}

/**
 * Run a notice inside `NOTICE_BUDGET_MS`. When the budget runs out the caller
 * gets `fallback` at once and whatever the notice is still doing is left to
 * finish on its own, but it can no longer start a send. Never throws.
 */
async function runNotice<T>(label: string, fallback: T, run: (budget: Budget) => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  const budget: Budget = {
    spent: false,
    remainingMs: () => Math.max(0, NOTICE_BUDGET_MS - (Date.now() - startedAt)),
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<typeof EXPIRED>((resolve) => {
    timer = setTimeout(() => {
      budget.spent = true;
      resolve(EXPIRED);
    }, NOTICE_BUDGET_MS);
  });
  const work = run(budget).catch((error: unknown) => {
    logFailure(`[esign-notifications] ${label} failed`, error);
    return fallback;
  });
  try {
    const result = await Promise.race([work, expired]);
    if (result === EXPIRED) {
      console.error(`[esign-notifications] ${label} ran out of time`);
      return fallback;
    }
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const EXPIRED = Symbol('notice budget spent');

interface Outgoing {
  to: string;
  subject: string;
  /** Built only when the message is about to be sent, so a failure to build is a failed send, not a lost notice. */
  build: () => ReactElement;
  replyTo?: string;
  signerId: number | null;
  /** `invitation_*` for an invitation, `notice_*` for everything else. */
  family: 'invitation' | 'notice';
  kind: string;
}

/**
 * Send every message in ONE batch, then record each outcome. Never throws and
 * never starts a send once the budget is spent. Returns, per message and in
 * order, whether the provider accepted it.
 */
async function deliver(
  budget: Budget,
  communityId: number,
  submissionId: number,
  messages: Outgoing[],
): Promise<boolean[]> {
  if (messages.length === 0) return [];

  let accepted = messages.map(() => false);
  if (!budget.spent && budget.remainingMs() > 0) {
    try {
      const requests = messages.map((message) => ({
        to: message.to,
        subject: message.subject,
        react: message.build(),
        category: 'transactional' as const,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      }));
      const result = await withTimeout(
        sendBulkEmail(requests, { partial: true }),
        Math.min(PROVIDER_BUDGET_MS, budget.remainingMs()),
      );
      accepted = messages.map((_, index) => result?.results[index]?.success === true);
    } catch (error) {
      logFailure('[esign-notifications] could not build the email', error);
    }
  }

  try {
    await createScopedClient(communityId).insert(
      esignEvents,
      messages.map((message, index) => ({
        communityId,
        submissionId,
        signerId: message.signerId,
        eventType: `${message.family}_${accepted[index] ? 'sent' : 'failed'}`,
        eventData: { kind: message.kind },
      })),
    );
  } catch (error) {
    logFailure('[esign-notifications] could not record email outcomes', error);
  }
  return accepted;
}

function branding(context: NoticeContext) {
  return { communityName: context.communityName };
}

function requestUrl(communityId: number, submissionId: number): string {
  return `${getBaseUrl()}/esign/submissions/${submissionId}?communityId=${communityId}`;
}

function signerLabel(signer: Pick<EsignSignerRecord, 'name' | 'email'>): string {
  return signer.name?.trim() || signer.email;
}

/** A signer's turn has come: nobody ahead of them is unfinished. */
function isInvited(
  signingOrder: string,
  signers: readonly EsignSignerRecord[],
  signer: EsignSignerRecord,
): boolean {
  return findBlockingPriorSigner(signingOrder, signers, signer) === null;
}

/**
 * Those of `invitees` whose invitation is still true right now: the request is
 * open, they have not acted, and their link is the one about to be emailed. A
 * correction committed since replaced the link and the address, and nobody at
 * the old address may be sent the document's name. A read that fails keeps
 * everyone: the signer's link says the rest.
 */
async function stillInvitable(
  communityId: number,
  submissionId: number,
  invitees: EsignSignerRecord[],
): Promise<EsignSignerRecord[]> {
  try {
    const scoped = createScopedClient(communityId);
    const rows = (await scoped.selectFrom(
      esignSubmissions,
      {},
      eq(esignSubmissions.id, submissionId),
    )) as EsignSubmissionRecord[];
    if (rows[0] === undefined || withEffectiveStatus(rows[0]).effectiveStatus !== 'pending') return [];
    const now = (await scoped.selectFrom(
      esignSigners,
      { id: esignSigners.id, slug: esignSigners.slug, status: esignSigners.status },
      eq(esignSigners.submissionId, submissionId),
    )) as Array<{ id: number; slug: string | null; status: string }>;
    return invitees.filter((signer) => {
      const fresh = now.find((row) => row.id === signer.id);
      return fresh?.slug === signer.slug && (fresh?.status === 'pending' || fresh?.status === 'opened');
    });
  } catch (error) {
    logFailure('[esign-notifications] could not re-read the request', error);
    return invitees;
  }
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export interface InvitationOutcome {
  signerId: number;
  sent: boolean;
}

/**
 * Invite these signers, as one batch. `kind` is `created` for a new request,
 * `turn` for a signer whose turn has just come, `corrected` for a signer whose
 * address was fixed, `reopened` for a request whose expiry was moved and
 * `resent` for an invitation the sender sent again. A turn invitation that could
 * not be sent is also reported to the sender, who is not on the page; one for a
 * request that is no longer open sends and records nothing.
 */
export async function sendInvitations(args: {
  communityId: number;
  submission: NoticeSubmission;
  /** Every signer on the request, as they stand now. */
  signers: EsignSignerRecord[];
  inviteIds: number[];
  kind: 'created' | 'turn' | 'corrected' | 'reopened' | 'resent';
  /** When the caller already knows what the request is called. */
  documentName?: string;
}): Promise<InvitationOutcome[]> {
  const { communityId, submission, signers, inviteIds, kind } = args;
  let invitees = signers.filter((signer) => inviteIds.includes(signer.id) && signer.slug);
  const failedAll = (): InvitationOutcome[] =>
    invitees.map((signer) => ({ signerId: signer.id, sent: false }));
  if (invitees.length === 0) return [];

  return runNotice('invitations', failedAll(), async (budget) => {
    const context = await loadContext(communityId, submission, args.documentName);
    // The request may have been canceled, declined or expired, or a signer
    // corrected, while this notice was being put together. A request just made
    // has had no time for any of it.
    if (kind !== 'created') {
      invitees = await stillInvitable(communityId, submission.id, invitees);
      if (invitees.length === 0) return [];
    }

    const messages: Outgoing[] = invitees.map((signer) => ({
      to: signer.email,
      subject: cleanSubject(`Signature requested: ${context.documentName}`),
      replyTo: context.replyTo,
      signerId: signer.id,
      family: 'invitation',
      kind,
      build: () =>
        EsignInvitationEmail({
          branding: branding(context),
          signerName: signer.name || signer.email,
          senderName: context.fromName,
          documentName: context.documentName,
          signingUrl: buildSigningUrl(submission.externalId, signer.slug as string),
          expiresAt: formatReminderExpiresAt(
            submission.expiresAt ? new Date(submission.expiresAt) : null,
            context.timeZone,
          ),
          messageBody: submission.messageBody ?? undefined,
          signers: toEmailSigningOrder(signers, signer.id, submission.signingOrder, context.timeZone),
          contact: context.contact,
        }),
    }));
    const accepted = await deliver(budget, communityId, submission.id, messages);
    const result = invitees.map((signer, index) => ({
      signerId: signer.id,
      sent: accepted[index] === true,
    }));

    const failed = invitees.filter((_, index) => !accepted[index]);
    if (kind === 'turn' && failed.length > 0) {
      await sendToSender(budget, communityId, submission, context, {
        kind: 'invitation_failed',
        eventKind: 'sender_invitation_failed',
        actorName: failed.map(signerLabel).join(', '),
      });
    }
    return result;
  });
}

// ---------------------------------------------------------------------------
// Notices to the sender and the signers
// ---------------------------------------------------------------------------

type UpdateKind = 'declined' | 'paper' | 'canceled' | 'finalize_failed' | 'invitation_failed';

const SUBJECTS: Record<UpdateKind, string> = {
  declined: 'Declined',
  paper: 'Will sign on paper',
  canceled: 'Canceled',
  finalize_failed: 'Signed copy not ready',
  invitation_failed: 'Invitation not sent',
};

/** Tell only the sender, in one batch of one. No-op when nobody can be reached. */
async function sendToSender(
  budget: Budget,
  communityId: number,
  submission: NoticeSubmission,
  context: NoticeContext,
  notice: { kind: UpdateKind; eventKind: string; actorName?: string; reason?: string },
): Promise<void> {
  const message = senderUpdate(communityId, submission, context, notice);
  if (message) await deliver(budget, communityId, submission.id, [message]);
}

function senderUpdate(
  communityId: number,
  submission: NoticeSubmission,
  context: NoticeContext,
  notice: { kind: UpdateKind; eventKind: string; actorName?: string; reason?: string },
): Outgoing | null {
  const sender = context.sender;
  if (!sender) return null;
  return {
    to: sender.email,
    subject: cleanSubject(`${SUBJECTS[notice.kind]}: ${context.documentName}`),
    signerId: null,
    family: 'notice',
    kind: notice.eventKind,
    build: () =>
      EsignUpdateEmail({
        branding: branding(context),
        recipientName: sender.name,
        documentName: context.documentName,
        kind: notice.kind,
        audience: 'sender',
        actorName: notice.actorName,
        reason: notice.reason,
        actionUrl: requestUrl(communityId, submission.id),
      }),
  };
}

/**
 * The sender gets their own copy of a notice, and where a signer shares their
 * address the sender's copy is the one sent. Signers who share an address with
 * EACH OTHER each still get their own, because each message carries its own
 * link and each is recorded against its own signer.
 */
function withoutSenderAddress(messages: Outgoing[], sender: RequestSender | null): Outgoing[] {
  if (!sender) return messages;
  const senderKey = addressKey(sender.email);
  return messages.filter((message) => message.signerId === null || addressKey(message.to) !== senderKey);
}

/** Everyone has signed and the signed copy exists: tell the sender and, unless links are shared by hand, every signer. */
export async function notifyCompleted(args: {
  communityId: number;
  submission: NoticeSubmission & { completedAt: Date | null };
  signers: EsignSignerRecord[];
}): Promise<void> {
  const { communityId, submission, signers } = args;
  await runNotice('completion notices', undefined, async (budget) => {
    const context = await loadContext(communityId, submission);
    const completedAt = submission.completedAt ? new Date(submission.completedAt) : new Date();
    const until = new Date(completedAt.getTime() + ESIGN_COPY_LINK_DAYS * DAY_MS);
    const completedText = () => formatReminderExpiresAt(completedAt, context.timeZone) ?? '';
    const messages: Outgoing[] = [];

    const sender = context.sender;
    if (sender) {
      messages.push({
        to: sender.email,
        subject: cleanSubject(`Signed by everyone: ${context.documentName}`),
        signerId: null,
        family: 'notice',
        kind: 'sender_completed',
        build: () =>
          EsignCompletedEmail({
            branding: branding(context),
            recipientName: sender.name,
            documentName: context.documentName,
            completedAt: completedText(),
            signerCount: signers.length,
            audience: 'sender',
            actionUrl: requestUrl(communityId, submission.id),
          }),
      });
    }
    if (submission.sendEmail) {
      for (const signer of signers) {
        if (!signer.slug) continue;
        const slug = signer.slug;
        messages.push({
          to: signer.email,
          subject: cleanSubject(`Signed by everyone: ${context.documentName}`),
          replyTo: context.replyTo,
          signerId: signer.id,
          family: 'notice',
          kind: 'completed',
          build: () =>
            EsignCompletedEmail({
              branding: branding(context),
              recipientName: signer.name || signer.email,
              documentName: context.documentName,
              completedAt: completedText(),
              signerCount: signers.length,
              audience: 'signer',
              actionUrl: buildSigningUrl(submission.externalId, slug),
              copyAvailableUntil: formatReminderExpiresAt(until, context.timeZone),
              contact: context.contact,
            }),
        });
      }
    }
    await deliver(budget, communityId, submission.id, withoutSenderAddress(messages, sender));
  });
}

/**
 * A signer declined. The sender hears who and why; every other signer whose
 * turn had come hears only that the request is closed. `signers` are the rows
 * as they stood BEFORE the decline, so who had been invited is not distorted by
 * the decliner now counting as unfinished.
 */
export async function notifyDeclined(args: {
  communityId: number;
  submission: NoticeSubmission;
  signers: EsignSignerRecord[];
  declinerId: number;
  reason?: string | null;
  /** The signer chose to sign on paper instead. */
  onPaper?: boolean;
}): Promise<void> {
  const { communityId, submission, signers, declinerId } = args;
  const kind = args.onPaper ? 'paper' : 'declined';
  await runNotice('decline notices', undefined, async (budget) => {
    const context = await loadContext(communityId, submission);
    const decliner = signers.find((signer) => signer.id === declinerId);
    const reason = (args.reason ? cleanSignerText(args.reason) : '') || undefined;
    const messages: Outgoing[] = [];

    const toSender = senderUpdate(communityId, submission, context, {
      kind,
      eventKind: `sender_${kind}`,
      actorName: decliner ? signerLabel(decliner) : undefined,
      reason,
    });
    if (toSender) messages.push(toSender);
    if (submission.sendEmail) {
      for (const signer of signers) {
        if (signer.id === declinerId || !isInvited(submission.signingOrder, signers, signer)) continue;
        messages.push(signerClosedMessage(context, signer, kind));
      }
    }
    await deliver(budget, communityId, submission.id, withoutSenderAddress(messages, context.sender));
  });
}

/** The request was canceled: tell every signer whose turn had come. */
export async function notifyCanceled(args: {
  communityId: number;
  submission: NoticeSubmission;
  signers: EsignSignerRecord[];
  /** What the sender wrote when they canceled. Shown to signers; a decline reason never is. */
  reason?: string | null;
}): Promise<void> {
  const { communityId, submission, signers } = args;
  const reason = (args.reason ? cleanSignerText(args.reason) : '') || undefined;
  if (!submission.sendEmail) return;
  await runNotice('cancel notices', undefined, async (budget) => {
    const context = await loadContext(communityId, submission);
    const messages = signers
      .filter((signer) => isInvited(submission.signingOrder, signers, signer))
      .map((signer) => signerClosedMessage(context, signer, 'canceled', reason));
    await deliver(budget, communityId, submission.id, messages);
  });
}

function signerClosedMessage(
  context: NoticeContext,
  signer: EsignSignerRecord,
  kind: 'declined' | 'paper' | 'canceled',
  reason?: string,
): Outgoing {
  return {
    to: signer.email,
    subject: cleanSubject(`${SUBJECTS[kind]}: ${context.documentName}`),
    replyTo: context.replyTo,
    signerId: signer.id,
    family: 'notice',
    kind,
    build: () =>
      EsignUpdateEmail({
        branding: branding(context),
        recipientName: signer.name || signer.email,
        documentName: context.documentName,
        kind,
        audience: 'signer',
        contact: context.contact,
        alreadySigned: signer.status === 'completed',
        ...(kind === 'canceled' && reason ? { reason } : {}),
      }),
  };
}

/** The last signature was saved but the signed copy could not be made: tell the sender. */
export async function notifyFinalizeFailed(args: {
  communityId: number;
  submission: NoticeSubmission;
}): Promise<void> {
  const { communityId, submission } = args;
  await runNotice('finalize failure notice', undefined, async (budget) => {
    const context = await loadContext(communityId, submission);
    await sendToSender(budget, communityId, submission, context, {
      kind: 'finalize_failed',
      eventKind: 'sender_finalize_failed',
    });
  });
}

// ---------------------------------------------------------------------------
// How long a signer may still see who to reply to
// ---------------------------------------------------------------------------

const CLOSED_STATUSES = new Set(['completed', 'declined', 'cancelled', 'expired']);

/**
 * A request that closed more than 30 days ago no longer shows a signer who to
 * contact: the person may have moved on and the link is old. When it closed is
 * the latest of its last update, completion and expiry. An open request always
 * shows its contact.
 */
export function isLongClosed(
  submission: {
    status: string;
    effectiveStatus?: string | null;
    updatedAt?: Date | string | null;
    completedAt?: Date | string | null;
    expiresAt?: Date | string | null;
  },
  now: Date = new Date(),
): boolean {
  if (!CLOSED_STATUSES.has(submission.effectiveStatus ?? submission.status)) return false;
  const times = [submission.updatedAt, submission.completedAt, submission.expiresAt]
    .filter((value): value is Date | string => value != null)
    .map((value) => new Date(value).getTime())
    .filter((time) => Number.isFinite(time));
  if (times.length === 0) return false;
  return now.getTime() - Math.max(...times) > CONTACT_VISIBLE_DAYS * DAY_MS;
}
