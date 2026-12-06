import type { EsignFieldDefinition } from '@propertypro/shared';

export interface FieldValue {
  fieldId: string;
  type: string;
  value: string;
  signedAt: string;
}

export type FieldValues = Record<string, FieldValue>;

export function isFieldCompleted(
  field: Pick<EsignFieldDefinition, 'type'>,
  value: FieldValue | undefined,
): boolean {
  if (!value) return false;
  if (field.type === 'checkbox') return value.value === 'true';
  return value.value.trim().length > 0;
}

/** Reading order across pages: page, then top to bottom, then left to right. */
export function sortFields(fields: EsignFieldDefinition[]): EsignFieldDefinition[] {
  return [...fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
}

const ACTION_LABEL: Record<string, string> = {
  signature: 'Sign here',
  initials: 'Initial here',
  date: 'Date signed',
  date_entry: 'Enter date',
  text: 'Enter text',
  checkbox: 'Tick',
};

/** What the field asks the signer to do: its own label, else a plain action. */
export function fieldActionLabel(field: EsignFieldDefinition): string {
  return field.label?.trim() || ACTION_LABEL[field.type] || 'Fill in';
}

const NOUN: Record<string, string> = {
  signature: 'signature',
  initials: 'initials',
  date: 'date signed',
  date_entry: 'date',
  text: 'text',
  checkbox: 'checkbox',
};

const VERB: Record<string, string> = {
  signature: 'Sign',
  initials: 'Initial',
  date: 'Add the date to',
  date_entry: 'Enter the date in',
  text: 'Fill in',
  checkbox: 'Tick',
};

/** "Sign the Owner Signature field", for the sentence that says what is missing. */
export function missingFieldMessage(field: EsignFieldDefinition, pageCount: number): string {
  const name = field.label?.trim() || NOUN[field.type] || 'required';
  const where = pageCount > 1 ? ` on page ${field.page + 1}` : '';
  return `${VERB[field.type] ?? 'Fill in'} the ${name} field${where}`;
}

export type Missing =
  | { kind: 'field'; field: EsignFieldDefinition }
  | { kind: 'consent' };

/** The first thing still stopping the signer from finishing, in reading order. */
export function findMissing(
  fields: EsignFieldDefinition[],
  values: FieldValues,
  consentChecked: boolean,
): Missing | null {
  const field = sortFields(fields).find((f) => f.required && !isFieldCompleted(f, values[f.id]));
  if (field) return { kind: 'field', field };
  if (!consentChecked) return { kind: 'consent' };
  return null;
}

/** The next unfilled required field after `afterId`, wrapping to the first. */
export function nextUnfilledField(
  fields: EsignFieldDefinition[],
  values: FieldValues,
  afterId: string | null,
): EsignFieldDefinition | null {
  const sorted = sortFields(fields);
  const open = sorted.filter((f) => f.required && !isFieldCompleted(f, values[f.id]));
  if (open.length === 0) return null;
  const afterIndex = afterId ? sorted.findIndex((f) => f.id === afterId) : -1;
  return open.find((f) => sorted.indexOf(f) > afterIndex) ?? open[0] ?? null;
}

/** Today's calendar date in the community's time zone, as YYYY-MM-DD. */
export function todayInZone(timeZone: string, now: Date = new Date()): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** "2026-11-30" as "November 30, 2026", with no time zone shifting, as the signed copy prints it. */
export function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function signingStorageKey(submissionExternalId: string, slug: string): string {
  return `esign-signing:${submissionExternalId}:${slug}`;
}

/**
 * True when another field on the page sits close enough that a larger tap area
 * around this one would overlap it. Distances are percentages of the page.
 */
export function isCrowded(field: EsignFieldDefinition, others: EsignFieldDefinition[]): boolean {
  const padX = 3;
  const padY = 2.5;
  return others.some(
    (o) =>
      o.id !== field.id &&
      o.page === field.page &&
      o.x < field.x + field.width + padX &&
      o.x + o.width > field.x - padX &&
      o.y < field.y + field.height + padY &&
      o.y + o.height > field.y - padY,
  );
}
