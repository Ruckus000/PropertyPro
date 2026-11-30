/**
 * Pure helpers for the signing page: the address a signer can write to, and
 * the date their copy stops downloading. No React, so both are testable alone.
 */

// A plain address only. The value comes off the wire and goes into an href, so
// anything with a space, a query character or a list separator is not used.
const PLAIN_ADDRESS = /^[^\s<>?&,;"'()]+@[^\s<>?&,;"'()]+\.[^\s<>?&,;"'()]+$/;

/** The sender's address when it is safe to link to, otherwise null. Never invents one. */
export function usableAddress(email: string | null | undefined): string | null {
  const trimmed = email?.trim();
  return trimmed && PLAIN_ADDRESS.test(trimmed) ? trimmed : null;
}

export function mailtoHref(email: string, subject: string): string {
  // A percent sign or hash in the address would otherwise be read by the mail
  // client as an escape or a fragment; the @ stays readable.
  const recipient = encodeURIComponent(email).replace(/%40/g, '@');
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}`;
}

/** "December 30, 2026 at 4:12 PM", read in the community's time zone so it matches the email. The time matters: the link stops then, not at midnight. */
export function formatCopyUntil(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/New_York' }).format(date);
  }
}
