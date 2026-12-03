import { shownSpelling } from '@/lib/utils/shown-spelling';

/** The slice of an activity-log row these helpers read. `createdAt` arrives as an ISO string. */
export interface TimelineEvent {
  id: number;
  signerId: number | null;
  eventType: string;
  eventData: Record<string, unknown> | null;
  createdAt: Date | string;
  /**
   * Who this row was about when it happened, when that is not who the signer is
   * now: their name, or name and address, was corrected since.
   */
  signerThen?: string | null;
  /** The manager behind an action they took; null when the row has no actor. */
  actorName?: string | null;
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
  paper: (to) => `Email that the request closed for paper signing sent to ${to}`,
  canceled: (to) => `Cancellation notice sent to ${to}`,
  sender_completed: () => 'Completion email sent to the sender',
  sender_declined: () => 'Decline notice sent to the sender',
  sender_paper: () => 'Email about signing on paper sent to the sender',
  sender_finalize_failed: () => 'Email about the unfinished document sent to the sender',
  sender_invitation_failed: () => 'Email about an invitation that failed sent to the sender',
};
const NOTICE_FAILED: Record<string, (to: string) => string> = {
  completed: (to) => `The completion email to ${to} may not have been sent`,
  declined: (to) => `The decline notice to ${to} may not have been sent`,
  paper: (to) => `The email to ${to} about paper signing may not have been sent`,
  canceled: (to) => `The cancellation notice to ${to} may not have been sent`,
  sender_completed: () => 'The completion email to the sender may not have been sent',
  sender_declined: () => 'The decline notice to the sender may not have been sent',
  sender_paper: () => 'The email about signing on paper to the sender may not have been sent',
  sender_finalize_failed: () => 'The email about the unfinished document to the sender may not have been sent',
  sender_invitation_failed: () => 'The email about the failed invitation to the sender may not have been sent',
};

const OWN = (table: Record<string, unknown>, key: string | null): key is string =>
  key !== null && Object.prototype.hasOwnProperty.call(table, key);

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function pair(value: unknown): { name: string | null; email: string | null } {
  const o = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return { name: text(o.name), email: text(o.email) };
}

function shortDate(value: unknown): string | null {
  const iso = text(value);
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** What a changed signer reads as: "name to Anne", "email from a@x to b@y", joined. */
function describeCorrection(event: TimelineEvent, actor: string, who: string | null): string {
  const from = pair(event.eventData?.from);
  const to = pair(event.eventData?.to);
  const owner = from.name ?? who ?? from.email ?? 'a signer';
  const parts: string[] = [];
  if (from.name !== to.name && to.name) parts.push(`name to ${to.name}`);
  if (from.email !== to.email && to.email) {
    parts.push(from.email ? `email from ${from.email} to ${to.email}` : `email to ${to.email}`);
  }
  const changed = parts.length > 0 ? ` ${parts.join(' and ')}` : ' details';
  const link = event.eventData?.newLink === true ? ' and gave them a new link' : '';
  return `${actor} changed ${owner}'s${changed}${link}`;
}

/** One readable line for an activity row, naming the signer where the row has one. */
export function describeEvent(event: TimelineEvent, signers: TimelineSigner[]): string {
  const signer = event.signerId === null ? undefined : signers.find((s) => s.id === event.signerId);
  const who = text(event.signerThen) ?? (signer ? (signer.name ?? signer.email) : null);
  const kind = kindOf(event);
  const actor = text(event.actorName) ?? 'A manager';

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
    case 'signer_completed': {
      if (!who) return titleCase(event.eventType);
      const identified = event.eventData?.identifiedBy;
      const how =
        identified === 'emailed_code'
          ? ' after entering an emailed code'
          : identified === 'code_waived'
            ? ' without a code, let through by a manager'
            : '';
      return `Signed by ${who}${how}`;
    }
    case 'declined':
      if (event.eventData?.paper === true) {
        return who ? `${who} chose to sign on paper instead` : 'A signer chose to sign on paper instead';
      }
      return who ? `Declined by ${who}` : 'Declined';
    case 'consent_given':
      return who ? `${who} agreed to sign electronically` : 'A signer agreed to sign electronically';
    case 'submission_completed':
      return 'Everyone signed, and the signed document was created';
    case 'submission_processing_failed':
      return 'The signed document could not be created';
    case 'reminder_sent':
      return who ? `Reminder sent to ${who}` : 'Reminder sent';
    case 'cancelled':
      return text(event.actorName) ? `${actor} canceled the request` : 'Request canceled';
    case 'code_required':
      return `${actor} turned on the emailed code`;
    case 'code_not_required':
      return `${actor} turned off the emailed code`;
    case 'code_sent':
      if (text(event.actorName)) return who ? `${actor} sent a new code to ${who}` : `${actor} sent a new code`;
      return who ? `Code sent to ${who}` : 'A code was sent';
    case 'code_send_failed':
      return who ? `A code to ${who} may not have been sent` : 'A code may not have been sent';
    case 'code_failed':
      return who ? `Wrong code entered for ${who}` : 'Wrong code entered';
    case 'code_verified':
      return who ? `${who} entered the emailed code` : 'An emailed code was entered';
    case 'code_waived':
      return who ? `${actor} let ${who} through without a code` : `${actor} let a signer through without a code`;
    case 'code_waiver_removed':
      return who ? `${actor} asked ${who} for a code again` : `${actor} asked a signer for a code again`;
    case 'signer_corrected':
      return describeCorrection(event, actor, who);
    case 'expiry_changed': {
      const from = shortDate(event.eventData?.from);
      const to = shortDate(event.eventData?.to);
      if (!to) return `${actor} removed the expiration`;
      return from
        ? `${actor} changed the expiration from ${from} to ${to}`
        : `${actor} set the expiration to ${to}`;
    }
    case 'link_revealed':
      return who ? `${actor} got ${who}'s signing link` : `${actor} got a signing link`;
    case 'filed_in_documents':
      return 'Filed in Documents. Only managers can see it until it is posted';
    case 'filing_failed':
      return 'Could not be filed in Documents';
    default:
      return who ? `${titleCase(event.eventType)}: ${who}` : titleCase(event.eventType);
  }
}

/** A decline, cancel or waiver reason, when the row carries one; shown as quoted text. */
export function declineReason(event: TimelineEvent): string | null {
  if (event.eventType !== 'declined' && event.eventType !== 'cancelled' && event.eventType !== 'code_waived') {
    return null;
  }
  return text(event.eventData?.reason);
}

function stamp(event: TimelineEvent): number {
  const t = new Date(event.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * For each row, who its signer was at the time. A correction changes the signer
 * in place, so without this everything the old person did (opened it, entered a
 * code) would read as done by the new one. `events` in the order they happened.
 */
export function signersThen(events: ReadonlyArray<Pick<TimelineEvent, 'signerId' | 'eventType' | 'eventData'>>): Array<string | null> {
  const then = new Map<number, string>();
  const labels: Array<string | null> = new Array(events.length).fill(null);
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]!;
    if (event.signerId === null) continue;
    labels[i] = then.get(event.signerId) ?? null;
    if (event.eventType !== 'signer_corrected') continue;
    const from = pair(event.eventData?.from);
    const name = from.name ?? from.email ?? 'A signer';
    then.set(event.signerId, event.eventData?.newLink === true && from.email && from.name ? `${name} (${from.email})` : name);
  }
  return labels;
}

/** This signer's rows since their link was last replaced: the ones about the address they have now. */
export function sinceLastNewLink<T extends TimelineEvent>(signerId: number, events: readonly T[]): T[] {
  const mine = events
    .filter((event) => event.signerId === signerId)
    .sort((a, b) => stamp(a) - stamp(b) || a.id - b.id);
  const last = mine.map((event) => event.eventType === 'signer_corrected' && event.eventData?.newLink === true).lastIndexOf(true);
  return mine.slice(last + 1).filter((event) => event.eventType !== 'signer_corrected');
}

/**
 * True when this signer's most recent invitation-or-reminder row is a failed
 * invitation, so their link has not reached them by email and nothing since
 * has said otherwise.
 */
export function invitationFailed(signerId: number, events: TimelineEvent[]): boolean {
  let latest: TimelineEvent | null = null;
  for (const event of sinceLastNewLink(signerId, events)) {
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
