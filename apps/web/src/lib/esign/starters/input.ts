/**
 * The values a manager types when sending a starter form, checked and turned
 * into what the page prints. Pure, so the send route, the preview route and the
 * screens all apply the same rules.
 */
import type { CommunityType } from '@propertypro/shared';
import {
  STARTER_NAME_MAX,
  STARTER_UNIT_MAX,
  type StarterDefinition,
  type StarterDetail,
  type StarterValues,
} from './definitions';

/** A value the form cannot take. `field` names the detail, or null for the form as a whole. */
export class StarterInputError extends Error {
  constructor(
    public readonly field: string | null,
    message: string,
  ) {
    super(message);
    this.name = 'StarterInputError';
  }
}

export interface StarterRawInput {
  signerName: string;
  unit: string;
  details: Readonly<Record<string, string>>;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** `2026-12-05` as "December 5, 2026", or null when it is not a real calendar date. */
export function writeOutDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Built in UTC and read back, so a 31st that does not exist is refused.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * Control characters (other than line breaks, handled below) and the invisible
 * marks that reverse the direction of text. Neither prints, and a direction
 * mark could make a label read one way on screen and another on the PDF.
 */
const UNPRINTABLE = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** One line: runs of spaces, tabs and line breaks become one space. */
function oneLine(value: string): string {
  // A lone surrogate (half of a character) prints as an empty box.
  return value.replace(UNPRINTABLE, '').replace(/\p{Cs}/gu, '').replace(/\s+/g, ' ').trim();
}

function checkDetail(detail: StarterDetail, raw: string | undefined): { stored: string; printed: string } {
  const value = raw ?? '';
  switch (detail.kind) {
    case 'text': {
      const stored = oneLine(value);
      if (!stored) {
        if (detail.optional) return { stored: '', printed: '' };
        throw new StarterInputError(detail.key, `Enter ${detail.label.toLowerCase()}.`);
      }
      if (stored.length > detail.max) {
        throw new StarterInputError(detail.key, `${detail.label} can be at most ${detail.max} characters.`);
      }
      return { stored, printed: stored };
    }
    case 'date': {
      const printed = writeOutDate(value.trim());
      if (!printed) throw new StarterInputError(detail.key, `Enter ${detail.label.toLowerCase()} as a date.`);
      return { stored: value.trim(), printed };
    }
    case 'choice': {
      const stored = value.trim();
      if (!detail.options.some((option) => option.value === stored)) {
        throw new StarterInputError(detail.key, `Choose ${detail.label.toLowerCase()}.`);
      }
      return { stored, printed: stored };
    }
    case 'list': {
      const stored = JSON.stringify(checkList(detail, value));
      return { stored, printed: stored };
    }
  }
}

/**
 * A list detail arrives as a JSON array of rows. Each cell is folded to one
 * line; a row left wholly empty is dropped; a row missing a required value is
 * refused, naming the row.
 */
function checkList(detail: Extract<StarterDetail, { kind: 'list' }>, value: string): string[][] {
  const unreadable = () => new StarterInputError(detail.key, `${detail.label} could not be read. Enter the rows again.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value || '[]');
  } catch {
    throw unreadable();
  }
  if (!Array.isArray(parsed)) throw unreadable();
  const rows: string[][] = [];
  for (const entry of parsed) {
    if (!Array.isArray(entry) || entry.length > detail.columns.length || entry.some((cell) => typeof cell !== 'string')) {
      throw unreadable();
    }
    const row = detail.columns.map((_column, index) => oneLine((entry[index] as string | undefined) ?? ''));
    if (row.every((cell) => !cell)) continue;
    const number = rows.length + 1;
    detail.columns.forEach((column, index) => {
      const cell = row[index]!;
      if (!cell && !column.optional) {
        throw new StarterInputError(detail.key, `Row ${number}: enter the ${column.label.toLowerCase()}.`);
      }
      if (cell.length > column.max) {
        throw new StarterInputError(
          detail.key,
          `Row ${number}: the ${column.label.toLowerCase()} can be at most ${column.max} characters.`,
        );
      }
    });
    rows.push(row);
  }
  if (rows.length === 0) throw new StarterInputError(detail.key, `Add at least one row to ${detail.label.toLowerCase()}.`);
  if (rows.length > detail.maxRows) {
    throw new StarterInputError(detail.key, `${detail.label} can have at most ${detail.maxRows} rows.`);
  }
  return rows;
}

/**
 * Check every value and return two copies: `stored` as typed (dates as
 * `YYYY-MM-DD`), which is what a "Send again" reopens with, and `printed`,
 * which is what the page shows. A list is JSON in both.
 */
export function checkStarterInput(
  definition: StarterDefinition,
  communityType: CommunityType,
  raw: StarterRawInput,
): { stored: StarterRawInput; printed: StarterValues } {
  if (!definition.types.includes(communityType)) {
    throw new StarterInputError(null, 'This form is not offered to this kind of community.');
  }
  const signerName = oneLine(raw.signerName);
  if (!signerName) throw new StarterInputError('signerName', "Enter the resident's name.");
  if (signerName.length > STARTER_NAME_MAX) {
    throw new StarterInputError('signerName', `The name can be at most ${STARTER_NAME_MAX} characters.`);
  }
  const unit = oneLine(raw.unit);
  if (!unit) throw new StarterInputError('unit', 'Enter the unit.');
  if (unit.length > STARTER_UNIT_MAX) {
    throw new StarterInputError('unit', `The unit can be at most ${STARTER_UNIT_MAX} characters.`);
  }

  const known = new Set(definition.details.map((detail) => detail.key));
  for (const key of Object.keys(raw.details)) {
    if (!known.has(key)) throw new StarterInputError(key, 'This form does not take that detail.');
  }

  const storedDetails: Record<string, string> = {};
  const printedDetails: Record<string, string> = {};
  for (const detail of definition.details) {
    const { stored, printed } = checkDetail(detail, raw.details[detail.key]);
    storedDetails[detail.key] = stored;
    printedDetails[detail.key] = printed;
  }
  return {
    stored: { signerName, unit, details: storedDetails },
    printed: { ...printedDetails, signerName, unit },
  };
}
