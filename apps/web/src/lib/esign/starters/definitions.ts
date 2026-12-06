/**
 * The starter forms: five one-page forms a manager can send without uploading
 * anything (study: docs/audits/2026-12-05-esign-starter-templates-study.md; the
 * look follows the design review, docs/audits/2026-12-05-esign-starter-forms-design-review.md,
 * round 2, which copies the conventions of real government and housing forms).
 *
 * Each form is plain data here: its words by community type, the details a
 * manager types, and the blocks of the page. `render.ts` turns one definition
 * plus the send-time values into the PDF and its field list together, so a
 * field is always the box it is printed as.
 *
 * Every word on these forms is a DRAFT until an attorney approves it. A form
 * reaches a real community only when `approvals.ts` lists the fingerprint of
 * its current words; changing any word changes the fingerprint.
 *
 * This module has no Node imports, so the screens can read the list.
 */
import type { CommunityType } from '@propertypro/shared';

/** The words that change with the kind of community. */
export interface StarterWords {
  /** Who gives the paper: "the association" or "the management office". */
  org: string;
  /** The same, starting a sentence. */
  Org: string;
  /** The office a resident asks: "association office", "management office". */
  office: string;
  /** The home, in a sentence: "unit", "home", "apartment". */
  home: string;
  /** The home, as a label: "Unit", "Lot or home", "Apartment". */
  Home: string;
  /** The documents a rules receipt lists unless the manager types others, one per row. */
  rulesDefault: readonly string[];
  /** The rules receipt's title. */
  rulesTitle: string;
}

export const STARTER_WORDS: Readonly<Record<CommunityType, StarterWords>> = {
  condo_718: {
    org: 'the association',
    Org: 'The association',
    office: 'association office',
    home: 'unit',
    Home: 'Unit',
    rulesDefault: ['Declaration of condominium', 'Bylaws', 'Rules and regulations'],
    rulesTitle: 'Receipt for Association Documents',
  },
  hoa_720: {
    org: 'the association',
    Org: 'The association',
    office: 'association office',
    home: 'home',
    Home: 'Lot or home',
    rulesDefault: ['Declaration of covenants', 'Bylaws', 'Association rules'],
    rulesTitle: 'Receipt for Association Documents',
  },
  apartment: {
    org: 'the management office',
    Org: 'The management office',
    office: 'management office',
    home: 'apartment',
    Home: 'Apartment',
    rulesDefault: ['Community rules and policies'],
    rulesTitle: 'Receipt for Community Rules',
  },
};

/** The edition printed in the form box and the footer. Part of the wording. */
export const STARTER_EDITION = 'Rev. 12/2026';

/** One column of a list detail: a row is one value per column. */
export interface StarterListColumn {
  key: string;
  label: string;
  max: number;
  optional?: boolean;
}

/** One value the manager types when sending. Required unless marked optional. */
export type StarterDetail =
  | { key: string; label: string; kind: 'text'; max: number; optional?: boolean; hint?: string }
  | { key: string; label: string; kind: 'date'; hint?: string }
  | { key: string; label: string; kind: 'choice'; options: ReadonlyArray<{ value: string; label: string }>; hint?: string }
  /**
   * Rows the manager adds one at a time (documents, keys, rooms). Sent and
   * stored as a JSON array of rows, each an array of strings in column order.
   */
  | {
      key: string;
      label: string;
      kind: 'list';
      columns: readonly StarterListColumn[];
      maxRows: number;
      /** Rows the screen starts with, from the community's words. */
      defaultFrom?: 'rulesDefault';
      hint?: string;
    };

/**
 * What the blocks are given: the details (dates already written out in words,
 * lists as JSON), the resident's name and their unit. In the wording
 * fingerprint each of these is a named hole, `{key}`, so the fingerprint covers
 * the words and not the values.
 */
export type StarterValues = Readonly<Record<string, string>> & {
  readonly signerName: string;
  readonly unit: string;
};

/** Who signs every starter form. One signer, one role. */
export const STARTER_ROLE = 'resident';

export interface StarterField {
  id: string;
  /** What the signing page reads out and shows while the box is empty. */
  label: string;
  required?: boolean;
  /** `date_entry` shows a date picker; the signed copy writes the date out. */
  type?: 'text' | 'date_entry';
}

/**
 * One box in a row. `span` is in twelfths of the page width; a row's spans add
 * up to 12. A cell with a `value` is a printed fact; a cell with a `field` is a
 * box the resident fills, and the field's rectangle is the whole box.
 */
export type StarterCell =
  | { span: number; label: string; hint?: string; value: string }
  | { span: number; label: string; hint?: string; unit?: string; field: StarterField };

export type StarterBlock =
  /** "Part 1  Resident": a numbered part tab and its rule. */
  | { kind: 'part'; text: string }
  /** One row of boxes. */
  | { kind: 'row'; cells: readonly StarterCell[] }
  /** A list the office filled in: a shaded header row, then one row each. */
  | { kind: 'table'; head: readonly string[]; spans: readonly number[]; rows: ReadonlyArray<readonly string[]>; boldFirst?: boolean }
  /**
   * Space kept for an attorney's notice. Drawn only on a draft; an approved
   * form will print the attorney's words in the same place.
   */
  | { kind: 'notice'; text: string }
  /** The sentence the resident ticks, with the box in a stub at its left. */
  | { kind: 'certify'; field: StarterField; text: string }
  /** A box for a longer, optional typed answer. The field IS the box. */
  | { kind: 'answerbox'; label: string; hint?: string; field: StarterField }
  /** "Sign here": the signature, the date signed and the printed name. */
  | { kind: 'sign' };

export interface StarterDefinition {
  key: string;
  /** The neutral form code printed in the form box and the footer. */
  code: string;
  /** The community types this form is offered to. */
  types: readonly CommunityType[];
  /** Document category the signed copy is filed in, by name, per type. */
  filingCategory: Readonly<Partial<Record<CommunityType, string>>>;
  /** The form's name in lists, before any detail is chosen. */
  name: (words: StarterWords) => string;
  /** What the manager reads in the list. */
  summary: (words: StarterWords) => string;
  title: (values: StarterValues, words: StarterWords) => string;
  /** The line under the title. */
  purpose: (values: StarterValues, words: StarterWords) => string;
  /** "Before you begin": short notes, each a bold head and a sentence or two. */
  before: (values: StarterValues, words: StarterWords) => ReadonlyArray<{ head: string; body: string }>;
  details: readonly StarterDetail[];
  blocks: (values: StarterValues, words: StarterWords) => readonly StarterBlock[];
}

const ALL_TYPES: readonly CommunityType[] = ['condo_718', 'hoa_720', 'apartment'];

const CORRESPONDENCE = { condo_718: 'Correspondence', hoa_720: 'Correspondence', apartment: 'Communications' } as const;

/** Unit, name and details are limited so the longest values still fit one page. */
export const STARTER_UNIT_MAX = 24;
export const STARTER_NAME_MAX = 60;

/** The rows of a list detail, or none when the value is not a list (a wording hole). */
export function listRows(value: string | undefined): string[][] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is string[] => Array.isArray(row) && row.every((cell) => typeof cell === 'string'),
    );
  } catch {
    return [];
  }
}

const HOW_GIVEN = [
  { value: 'in_person', label: 'In person' },
  { value: 'email', label: 'Email' },
  { value: 'mail', label: 'Mail' },
] as const;

function choiceLabel(options: ReadonlyArray<{ value: string; label: string }>, value: string | undefined): string {
  return options.find((option) => option.value === value)?.label ?? value ?? '';
}

function resident(values: StarterValues, words: StarterWords): StarterBlock {
  return { kind: 'row', cells: [{ span: 9, label: 'Name', value: values.signerName }, { span: 3, label: words.Home, value: values.unit }] };
}

const afterYouSign = (w: StarterWords) => ({
  head: 'After you sign',
  body: `You can download a copy of the signed form. ${w.Org} keeps the signed form with its records.`,
});
const questions = (w: StarterWords) => ({ head: 'Questions', body: `Ask the ${w.office} before you sign.` });
const yourDetails = (w: StarterWords, what: string) => ({
  head: 'Your details',
  body: `Your name and ${what} were filled in by ${w.org}. If anything is wrong, tell the ${w.office} before you sign.`,
});

const SIGN: StarterBlock = { kind: 'sign' };
const CERTIFY_PART: StarterBlock = { kind: 'part', text: 'Certification and signature' };

export const STARTER_FORMS: readonly StarterDefinition[] = [
  {
    key: 'rules-receipt',
    code: 'RR-1',
    name: (w) => w.rulesTitle,
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident confirms they got a copy of the documents you list, such as the ${w.rulesDefault[0]!.toLowerCase()}.`,
    title: (_v, w) => w.rulesTitle,
    purpose: () => 'Records that you received a copy of the documents listed in Part 2.',
    before: (_v, w) => [
      { head: 'Check the list', body: `Compare Part 2 with the copies you have. If one is missing, do not sign; ask the ${w.office} for it first.` },
      { head: 'What this records', body: 'Only that you received the documents listed, on the date shown. It does not change them.' },
      afterYouSign(w),
      questions(w),
    ],
    details: [
      {
        key: 'documents',
        label: 'Documents given',
        kind: 'list',
        columns: [
          { key: 'document', label: 'Document', max: 60 },
          { key: 'edition', label: 'Edition or date', max: 30, optional: true },
        ],
        maxRows: 8,
        defaultFrom: 'rulesDefault',
      },
      { key: 'dateGiven', label: 'Date given', kind: 'date' },
      { key: 'givenBy', label: 'Given by', kind: 'text', max: 60, hint: 'Your name and title, for example Dana Ruiz, community manager' },
      { key: 'howGiven', label: 'How given', kind: 'choice', options: HOW_GIVEN },
    ],
    blocks: (v, w) => [
      { kind: 'part', text: 'Resident' },
      resident(v, w),
      { kind: 'part', text: 'Documents received' },
      { kind: 'table', head: ['Document', 'Edition or date'], spans: [8, 4], rows: listRows(v.documents) },
      {
        kind: 'row',
        cells: [
          { span: 3, label: 'Date given', value: v.dateGiven ?? '' },
          { span: 6, label: 'Given by', value: v.givenBy ?? '' },
          { span: 3, label: 'How given', value: choiceLabel(HOW_GIVEN, v.howGiven) },
        ],
      },
      CERTIFY_PART,
      {
        kind: 'certify',
        field: { id: 'got_documents', label: 'I received a copy of each document listed in Part 2.' },
        text: 'I received a copy of each document listed in Part 2.',
      },
      SIGN,
    ],
  },
  {
    key: 'pet-registration',
    code: 'PET-1',
    name: () => 'Pet registration',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident tells ${w.org} about a pet: kind, name, weight, breed and rabies shot.`,
    title: () => 'Pet Registration',
    purpose: () => 'Complete one form for each pet.',
    before: (_v, w) => [
      yourDetails(w, w.home),
      { head: 'Your pet', body: 'Give the weight in pounds; your best estimate is fine. For a dog or cat, give the date the current rabies shot runs out, from the certificate or tag.' },
      afterYouSign(w),
      questions(w),
    ],
    details: [],
    blocks: (v, w) => [
      { kind: 'notice', text: "Notice about assistance animals and the community's pet rules. It is read before the pet details." },
      { kind: 'part', text: 'Resident' },
      resident(v, w),
      { kind: 'part', text: 'Pet' },
      {
        kind: 'row',
        cells: [
          { span: 3, label: 'Kind of pet', hint: 'dog, cat, bird', field: { id: 'pet_kind', label: 'Kind of pet' } },
          { span: 6, label: 'Pet’s name', field: { id: 'pet_name', label: "Pet's name" } },
          { span: 3, label: 'Weight', unit: 'lb', field: { id: 'pet_weight', label: 'Weight in pounds' } },
        ],
      },
      {
        kind: 'row',
        cells: [
          { span: 9, label: 'Breed and color', hint: 'for example, brown beagle mix', field: { id: 'pet_breed', label: 'Breed and color' } },
          {
            span: 3,
            label: 'Rabies shot good until',
            field: { id: 'pet_rabies_until', label: 'Rabies shot good until, for a dog or cat', required: false, type: 'date_entry' },
          },
        ],
      },
      CERTIFY_PART,
      {
        kind: 'certify',
        field: { id: 'pet_facts_true', label: 'The facts I gave about my pet on this form are true.' },
        text: 'The facts I gave about my pet on this form are true.',
      },
      SIGN,
    ],
  },
  {
    key: 'vehicle-registration',
    code: 'VEH-1',
    name: () => 'Vehicle registration',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident tells ${w.org} about a vehicle they park here: make, year, color and plate.`,
    title: () => 'Vehicle Registration',
    purpose: () => 'Complete one form for each vehicle.',
    before: (v, w) => [
      yourDetails(w, v.parkingSpace ? `${w.home} and assigned space` : w.home),
      { head: 'Your vehicle', body: 'Copy the plate exactly as it appears, letters and numbers, and name the state that issued it.' },
      afterYouSign(w),
      questions(w),
    ],
    details: [
      { key: 'parkingSpace', label: 'Assigned space or permit', kind: 'text', max: 24, optional: true, hint: 'Leave empty if this community does not assign spaces' },
    ],
    blocks: (v, w) => [
      { kind: 'part', text: 'Resident' },
      v.parkingSpace
        ? {
            kind: 'row',
            cells: [
              { span: 6, label: 'Name', value: v.signerName },
              { span: 3, label: w.Home, value: v.unit },
              { span: 3, label: 'Assigned space or permit', value: v.parkingSpace },
            ],
          }
        : resident(v, w),
      { kind: 'part', text: 'Vehicle' },
      {
        kind: 'row',
        cells: [
          { span: 6, label: 'Make and model', hint: 'for example, Toyota Camry', field: { id: 'vehicle_make_model', label: 'Make and model' } },
          { span: 3, label: 'Year', field: { id: 'vehicle_year', label: 'Year' } },
          { span: 3, label: 'Color', field: { id: 'vehicle_color', label: 'Color' } },
        ],
      },
      {
        kind: 'row',
        cells: [
          { span: 6, label: 'License plate number', field: { id: 'vehicle_plate', label: 'License plate number' } },
          { span: 6, label: 'State that issued the plate', field: { id: 'vehicle_plate_state', label: 'State that issued the plate' } },
        ],
      },
      CERTIFY_PART,
      {
        kind: 'certify',
        field: { id: 'vehicle_facts_true', label: 'The facts I gave about my vehicle on this form are true.' },
        text: 'The facts I gave about my vehicle on this form are true.',
      },
      SIGN,
    ],
  },
  {
    key: 'keys-receipt',
    code: 'KEY-1',
    name: () => 'Receipt for keys, fobs and remotes',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: () => 'The resident confirms they got the keys, fobs or remotes you list, with their numbers or tags.',
    title: () => 'Receipt for Keys, Fobs and Remotes',
    purpose: (_v, w) => `Records the items ${w.org} gave you.`,
    before: (_v, w) => [
      {
        head: 'Check the list',
        body: `Compare Part 2 with what you were handed, including each number or tag. If anything is missing or different, do not sign; ask the ${w.office} to correct the list.`,
      },
      { head: 'What this records', body: 'Which keys, fobs and remotes were given to you, on the date shown.' },
      afterYouSign(w),
      questions(w),
    ],
    details: [
      {
        key: 'items',
        label: 'Items given',
        kind: 'list',
        columns: [
          { key: 'item', label: 'Item', max: 40 },
          { key: 'quantity', label: 'Quantity', max: 6 },
          { key: 'tag', label: 'Number or tag', max: 30, optional: true },
        ],
        maxRows: 8,
        hint: 'For example: Door key, 2, K-304-A and K-304-B',
      },
      { key: 'dateGiven', label: 'Date given', kind: 'date' },
      { key: 'givenBy', label: 'Given by', kind: 'text', max: 60, hint: 'Your name and title, for example Dana Ruiz, leasing manager' },
    ],
    blocks: (v, w) => [
      { kind: 'part', text: 'Resident' },
      resident(v, w),
      { kind: 'part', text: 'Items received' },
      { kind: 'table', head: ['Item', 'Quantity', 'Number or tag'], spans: [6, 2, 4], rows: listRows(v.items) },
      {
        kind: 'row',
        cells: [
          { span: 3, label: 'Date given', value: v.dateGiven ?? '' },
          { span: 9, label: 'Given by', value: v.givenBy ?? '' },
        ],
      },
      CERTIFY_PART,
      {
        kind: 'certify',
        field: { id: 'got_items', label: 'I received each item listed in Part 2.' },
        text: 'I received each item listed in Part 2.',
      },
      SIGN,
    ],
  },
  {
    key: 'move-report',
    code: 'MOVE-1',
    name: () => 'Move-in or move-out condition report',
    // Apartments only (owner decision, 2026-12-05): a condo or HOA does not
    // usually inspect the inside of an owner's home.
    types: ['apartment'],
    filingCategory: { apartment: 'Move In/Out Docs' },
    summary: () => 'The resident sees the condition notes from the walk-through, room by room, and can say what they see differently.',
    title: (v) => (v.moveType === 'out' ? 'Move-Out Condition Report' : 'Move-In Condition Report'),
    purpose: (v, w) => `Records the condition of the ${w.home} at the ${v.moveType === 'out' ? 'move-out' : 'move-in'} walk-through.`,
    before: (_v, w) => [
      {
        head: 'Read the notes',
        body: `Go through Part 2 line by line. If you see something differently, write it in Part 3; your note becomes part of this report. Questions? Ask the ${w.office} before you sign.`,
      },
      afterYouSign(w),
    ],
    details: [
      {
        key: 'moveType',
        label: 'Move in or move out',
        kind: 'choice',
        options: [
          { value: 'in', label: 'Move in' },
          { value: 'out', label: 'Move out' },
        ],
      },
      { key: 'walkDate', label: 'Date of the walk-through', kind: 'date' },
      { key: 'walkBy', label: 'Walk-through done by', kind: 'text', max: 60 },
      {
        key: 'rooms',
        label: 'Condition, room by room',
        kind: 'list',
        columns: [
          { key: 'area', label: 'Area', max: 20 },
          { key: 'condition', label: 'Condition', max: 70 },
        ],
        maxRows: 6,
        hint: 'One row for each area, for example: Kitchen, all appliances work',
      },
    ],
    blocks: (v, w) => [
      { kind: 'part', text: 'Resident and walk-through' },
      {
        kind: 'row',
        cells: [
          { span: 6, label: 'Name', value: v.signerName },
          { span: 3, label: w.Home, value: v.unit },
          { span: 3, label: 'Walk-through date', value: v.walkDate ?? '' },
        ],
      },
      { kind: 'part', text: `Condition noted by ${w.org}` },
      {
        kind: 'table',
        head: ['Area', v.moveType === 'out' ? 'Condition at move-out' : 'Condition at move-in'],
        spans: [3, 9],
        rows: listRows(v.rooms),
        boldFirst: true,
      },
      { kind: 'row', cells: [{ span: 12, label: 'Walk-through done by', value: v.walkBy ?? '' }] },
      { kind: 'notice', text: 'Notice about the security deposit. It is read before the resident signs.' },
      { kind: 'part', text: 'Resident review and signature' },
      {
        kind: 'certify',
        field: { id: 'saw_notes', label: 'I was shown the condition notes in Part 2.' },
        text: 'I was shown the condition notes in Part 2.',
      },
      {
        kind: 'answerbox',
        label: 'Anything you see differently',
        hint: 'optional',
        field: { id: 'resident_differences', label: 'Anything you see differently', required: false },
      },
      SIGN,
    ],
  },
];

export function findStarterForm(key: string): StarterDefinition | undefined {
  return STARTER_FORMS.find((form) => form.key === key);
}

/** The forms offered to one kind of community, before the attorney gate. */
export function starterFormsForType(type: CommunityType): StarterDefinition[] {
  return STARTER_FORMS.filter((form) => form.types.includes(type));
}

/** The words the page prints around the blocks. Part of the wording. */
export const FIXED_WORDS = {
  beforeYouBegin: 'Before you begin',
  part: 'Part',
  form: 'Form',
  signHere: ['Sign', 'here'],
  signature: 'Signature of resident',
  dateSigned: 'Date signed',
  printedName: 'Printed name',
  noticeHead: 'Reserved for the attorney’s wording (draft only)',
  formPage: 'Form page 1 of 1',
  reference: 'Ref.',
  referencePending: 'given when sent',
  wording: 'Wording',
  draft: 'DRAFT: wording not yet reviewed by an attorney',
} as const;

export const SIGNATURE_FIELD = { id: 'signature', label: 'Your signature' } as const;
export const DATE_FIELD = { id: 'date_signed', label: 'Date you signed' } as const;
