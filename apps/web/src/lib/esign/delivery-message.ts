import type { EsignDelivery } from '@/hooks/use-esign-submissions';

export interface DeliveryMessage {
  tone: 'success' | 'warning';
  text: string;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What to tell the sender right after Send. "Sent" only ever names people the
 * mail service accepted; everyone else is named as waiting or as not emailed.
 *
 * `recipients` are the people in the order they were entered. When the request
 * goes one after another, the ones still waiting are the last `waiting` of them.
 */
export function describeDelivery(
  result: {
    delivery: EsignDelivery | null | undefined;
    replayed?: boolean;
    submission?: { sendEmail?: boolean; signingOrder?: string; status?: string };
    /** The created signers; `sortOrder` is the position in `recipients`. */
    signers?: Array<{ id: number; sortOrder: number }>;
  },
  recipients: string[],
): DeliveryMessage {
  // The first press may have stopped before it emailed anyone, so this claims
  // only that the request exists, and points at what the page can confirm.
  if (result.replayed) {
    const created = 'This request was already created.';
    const submission = result.submission;
    if (submission?.status && ['cancelled', 'canceled', 'declined', 'completed'].includes(submission.status)) {
      return { tone: 'warning', text: created };
    }
    if (submission?.sendEmail === false) {
      return { tone: 'warning', text: `${created} Copy the links to share it.` };
    }
    if (submission?.signingOrder === 'sequential') {
      return {
        tone: 'warning',
        text: `${created} Check below that each signer whose turn it is was emailed.`,
      };
    }
    return { tone: 'warning', text: `${created} Check below that each signer was emailed.` };
  }

  const delivery = result.delivery;
  if (!delivery) return { tone: 'success', text: 'Request created.' };
  if (!delivery.requested) {
    return { tone: 'success', text: 'Created. Copy the links to share it.' };
  }

  // Who failed is found by signer, then by position: two people can share a name.
  const position = new Map((result.signers ?? []).map((signer) => [signer.id, signer.sortOrder]));
  const failedAt = new Set<number>();
  for (const f of delivery.failed) {
    const at = position.get(f.signerId) ?? recipients.findIndex((n, i) => n === f.name && !failedAt.has(i));
    if (at >= 0) failedAt.add(at);
  }
  const failed = delivery.failed.map((f) => f.name);
  const waitingNames = delivery.waiting > 0 ? recipients.slice(-delivery.waiting) : [];
  const sentNames = recipients
    .slice(0, recipients.length - waitingNames.length)
    .filter((_, i) => !failedAt.has(i));

  const parts: string[] = [];
  if (delivery.sent > 0 && sentNames.length > 0) parts.push(`Sent to ${joinNames(sentNames)}.`);
  if (waitingNames.length > 0) {
    parts.push(
      `${joinNames(waitingNames)} will be emailed when it is their turn.`,
    );
  }
  if (failed.length > 0) {
    // "May not": the mail service refused or did not answer, which is not proof the message was lost.
    parts.push(
      `${joinNames(failed)} may not have received ${failed.length === 1 ? 'their link' : 'their links'}. Open the request to copy ${failed.length === 1 ? 'their link' : 'their links'} or send a reminder.`,
    );
    return { tone: 'warning', text: parts.join(' ') };
  }
  return { tone: 'success', text: parts.length > 0 ? parts.join(' ') : 'Request created.' };
}
