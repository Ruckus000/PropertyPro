import { shownSpelling } from '@/lib/utils/shown-spelling';

/** The slice of an activity-log row these helpers read. `createdAt` arrives as an ISO string. */
export interface TimelineEvent {
  id: number;
  signerId: number | null;
  eventType: string;
  eventData: Record<string, unknown> | null;
  createdAt: Date | string;
}

export interface TimelineSigner {
  id: number;
  name: string | null;
  email: string;
}

function titleCase(type: string): string {
  return shownSpelling(type.replace(/_/g, ' ')).replace(/\b\w/g, (c) => c.toUpperCase());
}

function kindOf(event: TimelineEvent): string | null {
  const kind = event.eventData?.kind;
  return typeof kind === 'string' ? kind : null;
}

// What each notice was, in words. Kinds the sender received say "the sender".
const NOTICE_SENT: Record<string, (to: string) => string> = {
  completed: (to) => `Completion email sent to ${to}`,
  declined: (to) => `Decline notice sent to ${to}`,
  canceled: (to) => `Cancellation notice sent to ${to}`,
  sender_completed: () => 'Completion email sent to the sender',
  sender_declined: () => 'Decline notice sent to the sender',
  sender_finalize_failed: () => 'Email about the unfinished document sent to the sender',
  sender_invitation_failed: () => 'Email about an invitation that failed sent to the sender',
};
const NOTICE_FAILED: Record<string, (to: string) => string> = {
  completed: (to) => `The completion email to ${to} may not have been sent`,
  declined: (to) => `The decline notice to ${to} may not have been sent`,
  canceled: (to) => `The cancellation notice to ${to} may not have been sent`,
  sender_completed: () => 'The completion email to the sender may not have been sent',
  sender_declined: () => 'The decline notice to the sender may not have been sent',
  sender_finalize_failed: () => 'The email about the unfinished document to the sender may not have been sent',
  sender_invitation_failed: () => 'The email about the failed invitation to the sender may not have been sent',
};

const OWN = (table: Record<string, unknown>, key: string | null): key is string =>
  key !== null && Object.prototype.hasOwnProperty.call(table, key);

/** One readable line for an activity row, naming the signer where the row has one. */
export function describeEvent(event: TimelineEvent, signers: TimelineSigner[]): string {
  const signer = event.signerId === null ? undefined : signers.find((s) => s.id === event.signerId);
  const who = signer ? (signer.name ?? signer.email) : null;
  const kind = kindOf(event);

  switch (event.eventType) {
    case 'invitation_sent':
      if (!who) return 'Invitation emailed';
      return kind === 'turn'
        ? `Invitation emailed to ${who} when it was their turn`
        : `Invitation emailed to ${who}`;
    case 'invitation_failed':
      return who ? `Invitation to ${who} may not have been sent` : 'An invitation may not have been sent';
    case 'notice_sent':
      return OWN(NOTICE_SENT, kind) ? NOTICE_SENT[kind]!(who ?? 'a signer') : 'Email sent';
    case 'notice_failed':
      return OWN(NOTICE_FAILED, kind) ? NOTICE_FAILED[kind]!(who ?? 'a signer') : 'An email may not have been sent';
    case 'signed_copy_downloaded':
      return who ? `${who} downloaded their signed copy` : 'A signer downloaded their signed copy';
    case 'opened':
      return who ? `Opened by ${who}` : 'Opened';
    case 'signed':
    case 'signer_completed':
      return who ? `Signed by ${who}` : titleCase(event.eventType);
    case 'declined':
      return who ? `Declined by ${who}` : 'Declined';
    case 'reminder_sent':
      return who ? `Reminder sent to ${who}` : 'Reminder sent';
    default:
      return who ? `${titleCase(event.eventType)}: ${who}` : titleCase(event.eventType);
  }
}

/** A decline reason, when the row carries one; shown as quoted text. */
export function declineReason(event: TimelineEvent): string | null {
  if (event.eventType !== 'declined') return null;
  const reason = event.eventData?.reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}

function stamp(event: TimelineEvent): number {
  const t = new Date(event.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * True when this signer's most recent invitation-or-reminder row is a failed
 * invitation, so their link has not reached them by email and nothing since
 * has said otherwise.
 */
export function invitationFailed(signerId: number, events: TimelineEvent[]): boolean {
  let latest: TimelineEvent | null = null;
  for (const event of events) {
    if (event.signerId !== signerId) continue;
    if (
      event.eventType !== 'invitation_failed' &&
      event.eventType !== 'invitation_sent' &&
      event.eventType !== 'reminder_sent'
    ) {
      continue;
    }
    if (!latest || stamp(event) > stamp(latest) || (stamp(event) === stamp(latest) && event.id > latest.id)) {
      latest = event;
    }
  }
  return latest?.eventType === 'invitation_failed';
}
