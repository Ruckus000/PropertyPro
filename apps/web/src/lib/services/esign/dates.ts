/**
 * E-sign date wording. Pure, so the signing service (which stamps the date) and
 * the PDF flattener (which prints it) cannot disagree on how a date reads.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a strict YYYY-MM-DD into UTC parts; null when it is not a real calendar date. */
export function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function format(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone,
  }).format(date);
}

/** "November 30, 2026": the calendar day it is right now in the community's time zone. */
export function formatSigningDate(now: Date, timeZone: string): string {
  try {
    return format(now, timeZone);
  } catch {
    // An unrecognised zone name must not block a signature.
    return format(now, 'UTC');
  }
}

/** "November 30, 2026" from a YYYY-MM-DD the signer picked; other text is returned untouched. */
export function formatEnteredDate(value: string): string {
  const parts = parseIsoDate(value);
  if (!parts) return value;
  return format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)), 'UTC');
}
