/**
 * Support inbox writes (reply, status, note), shared by the console routes and
 * the agent API.
 *
 * Each returns `{ status, body }` so the console keeps the exact response it
 * always produced; callers wrap it in `NextResponse.json`. `audit` is spread
 * LAST into the audit entry's metadata (the agent passes `{ via: 'agent_api' }`).
 * Message text is stored or sent as given; nothing here interprets it.
 *
 * ── Reply: the only path in the product that emails an arbitrary external
 *    address from a PropertyPro sender. Two rules follow. ──
 *
 * 1. THE RECIPIENT IS SERVER-DERIVED. The body schema accepts `{ body }` and
 *    nothing else; `to` comes from the thread row after it is loaded. Accepting
 *    a client-supplied recipient would turn an authenticated-admin XSS or CSRF
 *    into an open relay sending from support@getpropertypro.com — with our SPF,
 *    our DKIM and our domain reputation behind it.
 *
 * 2. NO AUTOMATIC SEND, EVER. This action is reached only through
 *    `requirePlatformAdmin()` or `requireAgentKey()`; the inbound webhook must never call it. No
 *    auto-acknowledgement, no vacation responder, no bounce-on-spam. Replying
 *    automatically to mail arriving at a published address is how a domain ends
 *    up on a blocklist.
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

import { createAdminTypedClient } from '@propertypro/db/supabase/admin';
import { sendEmail, SupportReplyEmail } from '@propertypro/email';
import {
  SUPPORT_MAILBOX_ADDRESS,
  SUPPORT_MAILBOX_SENDER_NAME,
  SUPPORT_THREAD_STATUSES,
  type SupportThreadStatus,
} from '@propertypro/shared';

import { assertNoDbError } from '@/lib/api/assert-no-db-error';
import { logAdminAction } from '@/lib/audit/log-admin-action';
import type { PlatformAdminUser } from '@/lib/auth/platform-admin';
import { getReplyParent, getThreadDetail } from '@/lib/server/inbox';
import {
  buildQuotedText,
  buildReplyHeaders,
  buildReplyReferences,
  buildReplySubject,
  replyFromAddress,
} from '@/lib/server/inbox-threading';

type Actor = Pick<PlatformAdminUser, 'id' | 'email'>;
export type InboxResult = { status: number; body: unknown };

const threadNotFound = (): InboxResult => ({
  status: 404,
  body: { error: { code: 'NOT_FOUND', message: 'Thread not found' } },
});

/**
 * `to` is deliberately absent. See rule 1 above — this is the single
 * highest-consequence line in the feature.
 */
export const replySchema = z.object({
  body: z.string().trim().min(1).max(50_000),
});

/** A send id from the package's test/dry-run mode, which transmitted nothing. */
const UNDELIVERED_ID = /^(test|dryrun)_/;

// Built from the shared constant, so a new status cannot be accepted here
// without also existing in the vocabulary and the database CHECK.
export const statusSchema = z.object({ status: z.enum(SUPPORT_THREAD_STATUSES) });

export const noteSchema = z.object({ body: z.string().trim().min(1).max(10_000) });

export async function sendInboxReply(
  actor: Actor,
  threadId: number,
  body: string,
  audit: Record<string, unknown> = {},
): Promise<InboxResult> {
  const detail = await getThreadDetail(threadId);
  if (!detail) return threadNotFound();

  const { thread } = detail;

  // `kind='email' AND direction='inbound'` — an internal note must never
  // become the parent, or its text is quoted back to the customer.
  const parent = await getReplyParent(threadId);

  const subject = buildReplySubject(parent?.subject ?? thread.subject);
  const headers = parent
    ? buildReplyHeaders({
        rfcMessageId: parent.rfcMessageId,
        references: parent.references,
      })
    : {};
  const from = replyFromAddress(thread.mailbox);

  const sent = await sendEmail({
    // SERVER-DERIVED. Never from the request body.
    to: thread.participantEmail,
    from,
    subject,
    category: 'transactional',
    headers,
    /**
     * A double-click or a platform retry cannot double-send.
     *
     * The PARENT id is part of the key because the payload depends on it:
     * subject, In-Reply-To, References and the quoted text all come from
     * getReplyParent. Resend honours a key for 24h and rejects a DIFFERENT
     * payload under an existing key with a 409 — so keying on the body alone
     * meant that sending the same short reply ("Thanks!", "Noted.") after a
     * new message had arrived threw, and the operator got a 500 with no
     * explanation for the next 24 hours.
     *
     * Residual, accepted: the same body with the same parent inside 24h is
     * still replayed by Resend — it returns the original id without sending.
     * That is a genuine duplicate, and detecting it would mean exposing
     * providerMessageId on InboxMessage, which is not worth the type change.
     */
    idempotencyKey: `support-reply:${threadId}:${parent?.id ?? 'none'}:${createHash('sha256')
      .update(body)
      .digest('hex')
      .slice(0, 16)}`,
    react: SupportReplyEmail({
      bodyText: body,
      quotedText: parent ? buildQuotedText({ textBody: parent.textBody }) : undefined,
      mailboxName: SUPPORT_MAILBOX_SENDER_NAME[thread.mailbox],
      mailboxAddress: SUPPORT_MAILBOX_ADDRESS[thread.mailbox],
    }),
  });

  /**
   * `sendEmail` resolves with `{ id: 'test_N' }` when RESEND_API_KEY is
   * unset, so on a misconfigured admin deployment every reply would report
   * "Sent" and go nowhere. The readiness probe lives on the WEB app and would
   * not catch it. Surfacing it is the only thing that does.
   */
  const delivered = !UNDELIVERED_ID.test(sent.id);

  // Send FIRST, then record. A failed insert after a successful send leaves a
  // sent-but-unrecorded reply, which is recoverable; the reverse would show
  // the operator a reply in the thread that was never delivered.
  const db = createAdminTypedClient();
  const now = new Date().toISOString();

  const { error: insertError } = await db.from('support_inbox_messages').insert({
    thread_id: threadId,
    kind: 'email',
    direction: 'outbound',
    // Outbound rows carry no RFC Message-ID: Resend does not return the one
    // it stamps. Threading survives via the References chain instead — see
    // buildReplyReferences.
    dedupe_key: createHash('sha256')
      .update(`outbound\n${threadId}\n${sent.id}\n${now}`)
      .digest('hex'),
    rfc_message_id: null,
    in_reply_to: parent?.rfcMessageId ?? null,
    references_ids: parent
      ? buildReplyReferences({
          rfcMessageId: parent.rfcMessageId,
          references: parent.references,
        })
      : null,
    delivered_to: null,
    from_email: from,
    from_name: 'PropertyPro Support',
    to_emails: [thread.participantEmail],
    cc_emails: null,
    subject,
    text_body: body,
    html_body: null,
    sent_at: now,
    received_at: now,
    provider_message_id: delivered ? sent.id : null,
    author_user_id: actor.id,
  });
  assertNoDbError(insertError, 'Failed to record the sent reply');

  await db
    .from('support_inbox_threads')
    /**
     * `message_count` counts EVERY message in the thread, inbound and
     * outbound alike — it is what the inbox list renders as "N messages".
     * Advancing `last_message_at` without it left every replied-to thread
     * undercounted by exactly its number of replies, which is how the two
     * threads answered from the console came to read "1 message" and
     * "2 messages" while holding 2 and 3.
     *
     * Read-then-write, matching the inbound service. Two replies racing on
     * one thread could lose a count; with a single operator and the
     * idempotency key above already collapsing the realistic double-send,
     * that is not worth an RPC to close.
     */
    .update({
      last_message_at: now,
      updated_at: now,
      message_count: thread.messageCount + 1,
    })
    .eq('id', threadId);

  await logAdminAction({
    admin: actor,
    action: 'support_thread_replied',
    resourceType: 'support_inbox_thread',
    resourceId: threadId,
    // Platform-level: a support thread belongs to no community, which is the
    // case this column is nullable for.
    communityId: null,
    metadata: {
      mailbox: thread.mailbox,
      to: thread.participantEmail,
      subject,
      delivered,
      provider_message_id: delivered ? sent.id : null,
      ...audit,
    },
  });

  return { status: 200, body: { ok: true, delivered } };
}

/**
 * PATCH status. `spam` is a shelf, not a delete: the thread leaves the default
 * list but stays readable. A false positive on a statutory records request is
 * not recoverable from a deleted row, and §718 response clocks do not stop for
 * a misfiling.
 */
export async function setThreadStatus(
  actor: Actor,
  threadId: number,
  status: SupportThreadStatus,
  audit: Record<string, unknown> = {},
): Promise<InboxResult> {
  const detail = await getThreadDetail(threadId);
  if (!detail) return threadNotFound();

  const previous = detail.thread.status;

  const db = createAdminTypedClient();
  const { error } = await db
    .from('support_inbox_threads')
    .update({ status: status, updated_at: new Date().toISOString() })
    .eq('id', threadId);
  assertNoDbError(error, 'Failed to update thread status');

  await logAdminAction({
    admin: actor,
    action: 'support_thread_status_changed',
    resourceType: 'support_inbox_thread',
    resourceId: threadId,
    communityId: null,
    oldValues: { status: previous },
    newValues: { status: status },
    metadata: { mailbox: detail.thread.mailbox, ...audit },
  });

  return { status: 200, body: { ok: true, status } };
}

/**
 * Add an internal note to a thread.
 *
 * A note shares `support_inbox_messages` with real emails so the thread
 * timeline is one index scan rather than a re-sorted UNION. What makes that
 * safe is not this handler but the database: `support_inbox_messages_kind_shape_check`
 * denies a `kind='note'` row any `from_email`, `to_emails` or `rfc_message_id`,
 * so a note is structurally unaddressable and cannot be emailed to anyone.
 *
 * A console note (no `audit`) is NOT audited via logAdminAction: the row
 * already carries `author_user_id` and `created_at`, so it is self-auditing.
 * An agent note IS audited (`support_thread_note_added`, `audit` spread into
 * the metadata): its row carries the owner's id as author, so without the
 * entry a note the agent wrote could not be told apart from one the owner
 * wrote. The entry records that a note was added, never its text. It is
 * best-effort, because the note is already in the thread when it is written.
 */
export async function addThreadNote(
  actor: Actor,
  threadId: number,
  body: string,
  audit?: Record<string, unknown>,
): Promise<InboxResult> {
  const detail = await getThreadDetail(threadId);
  if (!detail) return threadNotFound();

  const db = createAdminTypedClient();
  const { error } = await db.from('support_inbox_messages').insert({
    thread_id: threadId,
    kind: 'note',
    direction: 'internal',
    // A note is never a duplicate of anything, so the fence just needs to be
    // unique; a random component is the honest way to say that.
    dedupe_key: createHash('sha256').update(`note\n${threadId}\n${randomUUID()}`).digest('hex'),
    rfc_message_id: null,
    in_reply_to: null,
    references_ids: null,
    delivered_to: null,
    from_email: null,
    from_name: null,
    to_emails: null,
    cc_emails: null,
    subject: null,
    text_body: body,
    html_body: null,
    sent_at: null,
    provider_message_id: null,
    author_user_id: actor.id,
  });
  assertNoDbError(error, 'Failed to add note');

  if (audit) {
    await logAdminAction({
      admin: actor,
      action: 'support_thread_note_added',
      resourceType: 'support_inbox_thread',
      resourceId: threadId,
      communityId: null,
      metadata: { mailbox: detail.thread.mailbox, ...audit },
      // The note is already inserted: a 500 here would invite a retry that
      // adds the same note twice. A failed write goes to Sentry instead.
      bestEffort: true,
    });
  }

  return { status: 200, body: { ok: true } };
}
