/**
 * The starter forms: five one-page forms a manager can send without uploading
 * anything (study: docs/audits/2026-12-05-esign-starter-templates-study.md).
 *
 * Each form is plain data here: its words by community type, the details a
 * manager types, and the blocks of the page. `render.ts` turns one definition
 * plus the send-time values into the PDF and its field list together, so a
 * field can never be left off its line.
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
  /** The home, in a sentence: "unit", "home", "apartment". */
  home: string;
  /** The home, as a label: "Unit", "Lot or home", "Apartment". */
  Home: string;
  /** The documents a rules receipt lists unless the manager types others. */
  rulesDefault: string;
  /** The rules receipt's title. */
  rulesTitle: string;
}

export const STARTER_WORDS: Readonly<Record<CommunityType, StarterWords>> = {
  condo_718: {
    org: 'the association',
    home: 'unit',
    Home: 'Unit',
    rulesDefault: 'Declaration of condominium, bylaws, and rules and regulations',
    rulesTitle: "Receipt for the association's rules",
  },
  hoa_720: {
    org: 'the association',
    home: 'home',
    Home: 'Lot or home',
    rulesDefault: 'Declaration of covenants, bylaws, and association rules',
    rulesTitle: "Receipt for the association's rules",
  },
  apartment: {
    org: 'the management office',
    home: 'apartment',
    Home: 'Apartment',
    rulesDefault: 'Community rules and policies',
    rulesTitle: 'Receipt for the community rules',
  },
};

/** One value the manager types when sending. Every detail is required. */
export type StarterDetail =
  | { key: string; label: string; kind: 'text'; max: number; defaultFrom?: keyof StarterWords; hint?: string }
  | { key: string; label: string; kind: 'date'; hint?: string }
  | { key: string; label: string; kind: 'choice'; options: ReadonlyArray<{ value: string; label: string }>; hint?: string };

/**
 * What the blocks are given: the details (dates already written out in words),
 * the resident's name and their unit. In the wording fingerprint each of these
 * is a named hole, `{key}`, so the fingerprint covers the words and not the values.
 */
export type StarterValues = Readonly<Record<string, string>> & {
  readonly signerName: string;
  readonly unit: string;
};

/** Who signs every starter form. One signer, one role. */
export const STARTER_ROLE = 'resident';

export interface StarterField {
  id: string;
  label: string;
  required?: boolean;
}

export type StarterBlock =
  | { kind: 'section'; text: string }
  /** Printed values the app already holds. Never fields. */
  | { kind: 'facts'; cols?: 1 | 2; items: ReadonlyArray<readonly [label: string, value: string]> }
  /** A bordered block of printed text the manager wrote (condition notes). */
  | { kind: 'box'; label: string; text: string }
  /** One typed answer on its own row: caption above, the line the field sits on. */
  | { kind: 'input'; field: StarterField; caption: string }
  /** A taller box for a longer, optional typed answer. The field IS the box. */
  | { kind: 'answerbox'; field: StarterField; caption: string; height: number }
  /** Space kept for an attorney's words. Drawn only on a draft. */
  | { kind: 'attorney'; text: string }
  /** A box the resident ticks, with the sentence beside it. */
  | { kind: 'check'; field: StarterField; text: string }
  /** The signature line and the date it was signed. */
  | { kind: 'signature' };

export interface StarterDefinition {
  key: string;
  /** The neutral form code printed in the footer. */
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
  purpose: (values: StarterValues, words: StarterWords) => string;
  details: readonly StarterDetail[];
  blocks: (values: StarterValues, words: StarterWords) => readonly StarterBlock[];
}

const ALL_TYPES: readonly CommunityType[] = ['condo_718', 'hoa_720', 'apartment'];

const CORRESPONDENCE = { condo_718: 'Correspondence', hoa_720: 'Correspondence', apartment: 'Communications' } as const;

/** Unit, name and details are limited so the longest values still fit one page. */
export const STARTER_UNIT_MAX = 24;
export const STARTER_NAME_MAX = 60;

function who(values: StarterValues, words: StarterWords): StarterBlock {
  return { kind: 'facts', items: [['Name', values.signerName], [words.Home, values.unit]] };
}

const SIGNATURE: StarterBlock = { kind: 'signature' };

export const STARTER_FORMS: readonly StarterDefinition[] = [
  {
    key: 'rules-receipt',
    code: 'RR-1',
    name: (w) => w.rulesTitle,
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident confirms they got a copy of the documents you list, such as the ${w.rulesDefault.toLowerCase()}.`,
    title: (_v, w) => w.rulesTitle,
    purpose: () => 'Sign this form to show that you got a copy of the documents listed on it.',
    details: [
      { key: 'documents', label: 'Documents given', kind: 'text', max: 240, defaultFrom: 'rulesDefault' },
      { key: 'dateGiven', label: 'Date given', kind: 'date' },
    ],
    blocks: (v, w) => [
      { kind: 'section', text: 'Who this is for' },
      who(v, w),
      { kind: 'section', text: 'What you got' },
      { kind: 'facts', cols: 1, items: [[`Documents (listed by ${w.org})`, v.documents ?? ''], ['Date given', v.dateGiven ?? '']] },
      {
        kind: 'check',
        field: { id: 'got_documents', label: `I got a copy of these documents: ${v.documents ?? ''}.` },
        text: 'I got a copy of the documents listed on this form.',
      },
      SIGNATURE,
    ],
  },
  {
    key: 'pet-registration',
    code: 'PET-1',
    name: () => 'Pet registration',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident tells ${w.org} about a pet: kind, name, breed and weight.`,
    title: () => 'Pet registration',
    purpose: (_v, w) => `Use this form to tell ${w.org} about a pet that lives in your ${w.home}.`,
    details: [],
    blocks: (v, w) => [
      {
        kind: 'attorney',
        text: "Reserved for an attorney's wording about assistance animals.",
      },
      { kind: 'section', text: 'Who this is for' },
      who(v, w),
      { kind: 'section', text: 'Your pet' },
      { kind: 'input', caption: 'Kind of pet (for example dog, cat or bird)', field: { id: 'pet_kind', label: 'Kind of pet' } },
      { kind: 'input', caption: "Pet's name", field: { id: 'pet_name', label: "Pet's name" } },
      { kind: 'input', caption: 'Breed, or a short description', field: { id: 'pet_breed', label: 'Breed or description of your pet' } },
      { kind: 'input', caption: 'Weight in pounds', field: { id: 'pet_weight', label: "Pet's weight in pounds" } },
      {
        kind: 'check',
        field: { id: 'pet_facts_true', label: 'The facts I gave about my pet on this form are true.' },
        text: 'The facts I gave about my pet on this form are true.',
      },
      SIGNATURE,
    ],
  },
  {
    key: 'vehicle-registration',
    code: 'VEH-1',
    name: () => 'Vehicle registration',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: (w) => `The resident tells ${w.org} about a vehicle they park here: make, color and plate.`,
    title: () => 'Vehicle registration',
    purpose: (_v, w) => `Use this form to tell ${w.org} about a vehicle you park here.`,
    details: [],
    blocks: (v, w) => [
      { kind: 'section', text: 'Who this is for' },
      who(v, w),
      { kind: 'section', text: 'Your vehicle' },
      { kind: 'input', caption: 'Make and model (for example Toyota Camry)', field: { id: 'vehicle_make_model', label: 'Vehicle make and model' } },
      { kind: 'input', caption: 'Color', field: { id: 'vehicle_color', label: 'Vehicle color' } },
      { kind: 'input', caption: 'License plate number', field: { id: 'vehicle_plate', label: 'License plate number' } },
      { kind: 'input', caption: 'State on the license plate', field: { id: 'vehicle_plate_state', label: 'State that issued the plate' } },
      {
        kind: 'check',
        field: { id: 'vehicle_facts_true', label: 'The facts I gave about my vehicle on this form are true.' },
        text: 'The facts I gave about my vehicle on this form are true.',
      },
      SIGNATURE,
    ],
  },
  {
    key: 'keys-receipt',
    code: 'KEY-1',
    name: () => 'Receipt for keys, fobs and remotes',
    types: ALL_TYPES,
    filingCategory: CORRESPONDENCE,
    summary: () => 'The resident confirms they got the keys, fobs or remotes you list.',
    title: () => 'Receipt for keys, fobs and remotes',
    purpose: (_v, w) => `Sign this form to show that you got the items ${w.org} gave you.`,
    details: [
      { key: 'items', label: 'Items given', kind: 'text', max: 240, hint: 'For example: 2 door keys, 1 pool fob, 1 garage remote' },
      { key: 'dateGiven', label: 'Date given', kind: 'date' },
    ],
    blocks: (v, w) => [
      { kind: 'section', text: 'Who this is for' },
      who(v, w),
      { kind: 'section', text: 'What you got' },
      { kind: 'facts', cols: 1, items: [[`Items (listed by ${w.org})`, v.items ?? ''], ['Date given', v.dateGiven ?? '']] },
      {
        kind: 'check',
        field: { id: 'got_items', label: `I got these items: ${v.items ?? ''}.` },
        text: 'I got the items listed on this form.',
      },
      SIGNATURE,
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
    summary: () => 'The resident sees the condition notes from the walk-through, and can say what they see differently.',
    title: (v) => (v.moveType === 'out' ? 'Move-out condition report' : 'Move-in condition report'),
    purpose: (v, w) =>
      `This form records the condition of your ${w.home} at the walk-through when you moved ${v.moveType === 'out' ? 'out' : 'in'}.`,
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
      { key: 'walkBy', label: 'Walk-through done by', kind: 'text', max: 80 },
      { key: 'notes', label: 'Condition notes', kind: 'text', max: 300, hint: 'What was seen at the walk-through, room by room.' },
    ],
    blocks: (v, w) => [
      {
        kind: 'attorney',
        text: "Reserved for an attorney's wording about the security deposit.",
      },
      { kind: 'section', text: 'Who this is for' },
      who(v, w),
      { kind: 'section', text: 'The walk-through' },
      { kind: 'facts', items: [['Date', v.walkDate ?? ''], ['Done by', v.walkBy ?? '']] },
      { kind: 'box', label: `Condition notes written at the walk-through by ${w.org}`, text: v.notes ?? '' },
      {
        kind: 'check',
        field: { id: 'saw_notes', label: `I was shown the condition notes on this form, written on ${v.walkDate ?? ''}.` },
        text: 'I was shown the condition notes on this form.',
      },
      {
        kind: 'answerbox',
        height: 50,
        caption: 'Anything you see differently (optional)',
        field: { id: 'resident_differences', label: 'Anything you see differently, optional', required: false },
      },
      SIGNATURE,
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

/** The caption above the signature line and the date beside it. Part of the wording. */
export const SIGNATURE_CAPTION = 'Your signature';
export const DATE_CAPTION = 'Date signed';
export const SIGNATURE_FIELD = { id: 'signature', label: 'Your signature' } as const;
export const DATE_FIELD = { id: 'date_signed', label: 'Date you signed' } as const;
