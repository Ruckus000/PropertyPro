/**
 * The starter forms (study: docs/audits/2026-12-05-esign-starter-templates-study.md;
 * look: docs/audits/2026-12-05-esign-starter-forms-design-review.md, round 2).
 *
 * Every form, for every kind of community it is offered to, with ordinary
 * values and with every value at its declared maximum, drafted and approved:
 * each field is a ruled box actually drawn in the PDF and at least the phone's
 * touch floor, no field covers another box's words, nothing overlaps,
 * everything is inside the margins, labels are unique, and the form fits one
 * page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { CommunityType } from '@propertypro/shared';
import { STARTER_APPROVALS, starterAvailability } from '../../src/lib/esign/starters/approvals';
import {
  FIXED_WORDS,
  STARTER_FORMS,
  STARTER_NAME_MAX,
  STARTER_UNIT_MAX,
  STARTER_WORDS,
  type StarterDefinition,
} from '../../src/lib/esign/starters/definitions';
import { wordingFingerprint, wordingHash } from '../../src/lib/esign/starters/fingerprint';
import { checkStarterInput, StarterInputError, writeOutDate, type StarterRawInput } from '../../src/lib/esign/starters/input';
import { BODY_LIMIT, groupedFingerprint, renderStarter, type StarterFontBytes, type StarterRender } from '../../src/lib/esign/starters/render';
import { starterTextCopy } from '../../src/lib/esign/starters/text-copy';
import { externalIdForRequestKey, starterReferenceFor } from '../../src/lib/esign/request-id';
import { layoutErrors, readBackFieldErrors } from './helpers/starter-checks';

const font = (name: string) => new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../assets/fonts', name)));
const fonts: StarterFontBytes = {
  regular: font('LiberationSans-Regular.ttf'),
  bold: font('LiberationSans-Bold.ttf'),
  italic: font('LiberationSans-Italic.ttf'),
  fallback: font('DejaVuSans.ttf'),
};

const rows = (...entries: string[][]) => JSON.stringify(entries);

const ORDINARY_DETAILS: Record<string, string> = {
  documents: rows(['Declaration of condominium', 'As amended through March 2025'], ['Bylaws', ''], ['Rules and regulations', 'January 2026']),
  dateGiven: '2026-12-05',
  givenBy: 'Dana Ruiz, community manager',
  howGiven: 'email',
  items: rows(['Door key', '2', 'K-304-A, K-304-B'], ['Pool fob', '1', '0452']),
  parkingSpace: 'Space 112',
  moveType: 'in',
  walkDate: '2026-12-01',
  walkBy: 'Dana Ruiz, community manager',
  rooms: rows(['Living room', 'Small scuff on the north wall.'], ['Kitchen', 'All appliances work.']),
};

/** Real words up to the limit: a run of "W" is wider than anything a manager types. */
function longWords(max: number): string {
  const sentence = 'Declaration, amended bylaws, parking policy, pool rules and the pet addendum. ';
  return sentence.repeat(Math.ceil(max / sentence.length)).slice(0, max).trim();
}

function maximumDetails(definition: StarterDefinition): Record<string, string> {
  const details: Record<string, string> = {};
  for (const detail of definition.details) {
    if (detail.kind === 'text') details[detail.key] = longWords(detail.max);
    else if (detail.kind === 'date') details[detail.key] = '2026-09-30';
    else if (detail.kind === 'choice') details[detail.key] = detail.options.at(-1)!.value;
    else {
      details[detail.key] = JSON.stringify(
        Array.from({ length: detail.maxRows }, () => detail.columns.map((column) => longWords(column.max))),
      );
    }
  }
  return details;
}

function detailsFor(definition: StarterDefinition, maximum: boolean): Record<string, string> {
  if (maximum) return maximumDetails(definition);
  return Object.fromEntries(definition.details.map((detail) => [detail.key, ORDINARY_DETAILS[detail.key]!]));
}

const LONG_ASSOCIATION = 'The Residences at Grand Bayshore Harbour Condominium Association of Miami, Inc.';
const LONG_ADDRESS = '1200 Brickell Bay Drive, Building 2 Management Office, Miami, FL 33131';
const LONG_CONTACT = 'Office (305) 555-0142  ·  management-office@grandbayshoreharbourcondominium.example';

async function draw(
  definition: StarterDefinition,
  type: CommunityType,
  options: { maximum: boolean; draft: boolean; reference?: string | null; contactLine?: string },
) {
  const raw: StarterRawInput = options.maximum
    ? {
        signerName: longWords(STARTER_NAME_MAX).replace(/[,.]/g, ''),
        unit: longWords(STARTER_UNIT_MAX).replace(/[,.]/g, ''),
        details: detailsFor(definition, true),
      }
    : { signerName: 'Maria Pena', unit: '304', details: detailsFor(definition, false) };
  const { printed } = checkStarterInput(definition, type, raw);
  return renderStarter(
    definition,
    {
      communityType: type,
      associationName: options.maximum ? LONG_ASSOCIATION : 'Sunset Condos',
      addressLine: options.maximum ? LONG_ADDRESS : '100 Ocean Drive, Miami, FL 33139',
      contactLine: options.contactLine ?? (options.maximum ? LONG_CONTACT : 'Office (305) 555-0142'),
      values: printed,
      draft: options.draft,
      reference: options.reference === undefined ? 'R-7F3A-91C2' : options.reference,
    },
    fonts,
  );
}

const CASES = STARTER_FORMS.flatMap((definition) =>
  definition.types.flatMap((type) =>
    [false, true].flatMap((maximum) =>
      [true, false].map((draft) => ({ definition, type, maximum, draft })),
    ),
  ),
);

const texts = (rendered: StarterRender) => rendered.layout.printed.flatMap((mark) => (mark.text ? [mark.text] : []));

describe('starter forms: every form, every type, ordinary and maximum values', () => {
  it('covers the five forms across 13 form-and-type pairs', () => {
    expect(STARTER_FORMS.map((form) => form.key)).toEqual([
      'rules-receipt',
      'pet-registration',
      'vehicle-registration',
      'keys-receipt',
      'move-report',
    ]);
    expect(CASES).toHaveLength(13 * 4);
  });

  it.each(CASES.map((c) => [`${c.definition.key} ${c.type}${c.maximum ? ' at maximum' : ''}${c.draft ? ' (draft)' : ''}`, c] as const))(
    '%s fits one page, passes every layout rule, and every field is a drawn box',
    async (_name, { definition, type, maximum, draft }) => {
      const rendered = await draw(definition, type, { maximum, draft });
      expect(layoutErrors(rendered)).toEqual([]);
      expect(await readBackFieldErrors(rendered.fieldsSchema, rendered.pdfBytes)).toEqual([]);
      expect(rendered.layout.bottom).toBeLessThanOrEqual(BODY_LIMIT);
    },
  );

  it('rows in every part add up to the page width', () => {
    for (const definition of STARTER_FORMS) {
      for (const type of definition.types) {
        const { printed } = checkStarterInput(definition, type, { signerName: 'A', unit: '1', details: detailsFor(definition, false) });
        for (const block of definition.blocks(printed, STARTER_WORDS[type])) {
          if (block.kind === 'row') expect(block.cells.reduce((sum, cell) => sum + cell.span, 0), definition.key).toBe(12);
          if (block.kind === 'table') {
            expect(block.spans.reduce((sum, span) => sum + span, 0), definition.key).toBe(12);
            expect(block.spans).toHaveLength(block.head.length);
          }
        }
      }
    }
  });
});

describe('the checks themselves go red', () => {
  const pet = STARTER_FORMS.find((form) => form.key === 'pet-registration')!;

  it('read-back reports a field moved off its box, and a tick box moved off its square', async () => {
    const rendered = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const moved = structuredClone(rendered.fieldsSchema);
    moved.fields.find((f) => f.id === 'pet_name')!.y += (40 / 792) * 100;
    moved.fields.find((f) => f.id === 'pet_facts_true')!.x += (200 / 612) * 100;
    expect(await readBackFieldErrors(moved, rendered.pdfBytes)).toEqual([
      'no drawn box around pet_name',
      'no drawn box around pet_facts_true',
      'no tick square in pet_facts_true',
    ]);
  });

  it('reports a field that covers another box’s words', async () => {
    const rendered = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const kind = rendered.layout.slots.get('pet_kind')!;
    const label = rendered.layout.printed.find((mark) => mark.text === 'Pet’s name')!;
    label.x = kind.rect.x + 4;
    expect(layoutErrors(rendered)).toContain('covers: pet_kind covers text "Pet’s name"');
  });

  it('reports a field smaller than the touch floor', async () => {
    const rendered = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const field = rendered.fieldsSchema.fields.find((f) => f.id === 'pet_weight')!;
    const slot = rendered.layout.slots.get('pet_weight')!;
    slot.rect.h = 40;
    slot.rect.y += 10;
    field.height = (40 / 792) * 100;
    expect(layoutErrors(rendered)).toContain('touch floor: pet_weight is 132.0 by 40.0');
  });
});

describe('the draft marking and the footer', () => {
  const rules = STARTER_FORMS[0]!;
  const pet = STARTER_FORMS[1]!;

  it('prints the attorney notice on a draft and not on an approved form', async () => {
    const draft = await draw(rules, 'condo_718', { maximum: false, draft: true });
    const approved = await draw(rules, 'condo_718', { maximum: false, draft: false });
    const wording = `Wording ${groupedFingerprint(wordingFingerprint(rules, 'condo_718'))}`;
    for (const rendered of [draft, approved]) {
      expect(texts(rendered)).toEqual(expect.arrayContaining(['Form RR-1 (Rev. 12/2026)', 'Form page 1 of 1', wording]));
    }
    expect(texts(draft)).toContain(FIXED_WORDS.draft);
    expect(texts(approved)).not.toContain(FIXED_WORDS.draft);
  });

  it('keeps the attorney’s space only on a draft', async () => {
    const draft = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const approved = await draw(pet, 'condo_718', { maximum: false, draft: false });
    expect(texts(draft)).toContain(FIXED_WORDS.noticeHead);
    expect(texts(approved)).not.toContain(FIXED_WORDS.noticeHead);
  });

  it('prints the request reference, or says it comes with the send', async () => {
    expect(texts(await draw(pet, 'condo_718', { maximum: false, draft: true }))).toContain('Ref. R-7F3A-91C2');
    expect(texts(await draw(pet, 'condo_718', { maximum: false, draft: true, reference: null }))).toContain('Ref. given when sent');
  });

  it('takes the reference from the start of the id the request will have', () => {
    const key = '6f1c2a9e-1111-4a2b-9c3d-0e5f6a7b8c9d';
    const id = externalIdForRequestKey(7, 'manager-1', key).toUpperCase();
    expect(starterReferenceFor(7, 'manager-1', key)).toBe(`R-${id.slice(0, 4)}-${id.slice(4, 8)}`);
    expect(starterReferenceFor(8, 'manager-1', key)).not.toBe(starterReferenceFor(7, 'manager-1', key));
  });

  it('leaves out a contact line it cannot print, rather than refuse the send', async () => {
    const rendered = await draw(pet, 'condo_718', { maximum: false, draft: true, contactLine: 'Office שלום' });
    expect(texts(rendered).some((text) => text.includes('Office'))).toBe(false);
    expect(layoutErrors(rendered)).toEqual([]);
  });

  it('draws a name Liberation Sans cannot print in DejaVu Sans, whole', async () => {
    const { printed } = checkStarterInput(pet, 'condo_718', { signerName: 'Lǎo Wáng', unit: '304', details: {} });
    const rendered = await renderStarter(
      pet,
      { communityType: 'condo_718', associationName: 'Sunset Condos', addressLine: '', contactLine: '', values: printed, draft: true, reference: null },
      fonts,
    );
    expect(texts(rendered)).toContain('Lǎo Wáng');
    const doc = await PDFDocument.load(rendered.pdfBytes);
    const fontDict = doc.getPage(0).node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
    const names = fontDict
      .keys()
      .map((key) => String((doc.context.lookup(fontDict.get(key)) as PDFDict).get(PDFName.of('BaseFont'))));
    expect(names.some((name) => name.includes('DejaVuSans'))).toBe(true);
    expect(names.some((name) => name.includes('LiberationSans-Bold'))).toBe(true);
  });
});

describe('wording fingerprints', () => {
  /**
   * The words an attorney will read. A change to any word of any form changes
   * its fingerprint and turns this red: update the list, and the form needs a
   * new approval before it reaches a real community.
   */
  const EXPECTED: Record<string, string> = {
    'rules-receipt condo_718': '28FBA73F',
    'rules-receipt hoa_720': 'B07166A3',
    'rules-receipt apartment': 'F993136A',
    'pet-registration condo_718': '71A8F337',
    'pet-registration hoa_720': 'AE77CE94',
    'pet-registration apartment': '0E07C863',
    'vehicle-registration condo_718': '67C1C642',
    'vehicle-registration hoa_720': '7644ABEB',
    'vehicle-registration apartment': 'A7F5AAA2',
    'keys-receipt condo_718': '46E7EF7D',
    'keys-receipt hoa_720': 'ED2B188B',
    'keys-receipt apartment': '410004AC',
    'move-report apartment': 'E02C6D58',
  };

  it('match the list', () => {
    const actual = Object.fromEntries(
      STARTER_FORMS.flatMap((form) => form.types.map((type) => [`${form.key} ${type}`, wordingFingerprint(form, type)])),
    );
    expect(actual).toEqual(EXPECTED);
  });

  it('cover both the move-in and the move-out words', () => {
    const move = STARTER_FORMS.find((form) => form.key === 'move-report')!;
    const onlyIn = { ...move, details: move.details.map((d) => (d.kind === 'choice' ? { ...d, options: d.options.slice(0, 1) } : d)) };
    expect(wordingFingerprint(onlyIn, 'apartment')).not.toBe(wordingFingerprint(move, 'apartment'));
  });

  it('change when one word changes, and not when a typed value or a column width does', () => {
    const rules = STARTER_FORMS[0]!;
    const reworded = { ...rules, purpose: () => 'Records that you got a copy of the documents listed in Part 2.' };
    expect(wordingFingerprint(reworded, 'condo_718')).not.toBe(wordingFingerprint(rules, 'condo_718'));
    const rewritten = {
      ...rules,
      before: (v: Parameters<typeof rules.before>[0], w: Parameters<typeof rules.before>[1]) =>
        rules.before(v, w).map((note, index) => (index === 0 ? { ...note, body: `${note.body} Thank you.` } : note)),
    };
    expect(wordingFingerprint(rewritten, 'condo_718')).not.toBe(wordingFingerprint(rules, 'condo_718'));
    const widened = {
      ...rules,
      blocks: (v: Parameters<typeof rules.blocks>[0], w: Parameters<typeof rules.blocks>[1]) =>
        rules.blocks(v, w).map((block) => (block.kind === 'table' ? { ...block, spans: [6, 6] } : block)),
    };
    expect(wordingFingerprint(widened, 'condo_718')).toBe(wordingFingerprint(rules, 'condo_718'));
  });
});

describe('the attorney gate', () => {
  const rules = STARTER_FORMS[0]!;
  const move = STARTER_FORMS.find((form) => form.key === 'move-report')!;

  it('every recorded approval matches the current words', () => {
    for (const approval of STARTER_APPROVALS) {
      const form = STARTER_FORMS.find((candidate) => candidate.key === approval.key);
      expect(form, `approval for unknown form ${approval.key}`).toBeDefined();
      expect(wordingHash(form!, approval.communityType), `stale approval for ${approval.key} ${approval.communityType}`).toBe(
        approval.wordingHash,
      );
      expect(approval.fingerprint).toBe(approval.wordingHash.slice(0, 8).toUpperCase());
    }
  });

  it('offers an unapproved form to a demo as a draft, and to a real community not at all', () => {
    expect(starterAvailability(rules, 'condo_718', true, [])).toBe('draft');
    expect(starterAvailability(rules, 'condo_718', false, [])).toBe('unavailable');
  });

  it('offers an approved form to everyone, but only for the type and words approved', () => {
    const approval = {
      key: 'rules-receipt',
      communityType: 'condo_718' as const,
      fingerprint: wordingFingerprint(rules, 'condo_718'),
      wordingHash: wordingHash(rules, 'condo_718'),
      approvedBy: 'Test',
      approvedOn: '2026-12-05',
    };
    expect(starterAvailability(rules, 'condo_718', false, [approval])).toBe('approved');
    expect(starterAvailability(rules, 'condo_718', true, [approval])).toBe('approved');
    expect(starterAvailability(rules, 'hoa_720', false, [approval])).toBe('unavailable');
    // The short fingerprint names a version; only the full hash approves one.
    expect(starterAvailability(rules, 'condo_718', false, [{ ...approval, wordingHash: '0'.repeat(64) }])).toBe('unavailable');
  });

  it('never offers the move report to a condo or HOA, even to a demo', () => {
    expect(starterAvailability(move, 'condo_718', true, [])).toBe('unavailable');
    expect(starterAvailability(move, 'hoa_720', true, [])).toBe('unavailable');
  });
});

describe('what a manager can type', () => {
  const rules = STARTER_FORMS[0]!;
  const vehicle = STARTER_FORMS.find((form) => form.key === 'vehicle-registration')!;
  const move = STARTER_FORMS.find((form) => form.key === 'move-report')!;
  const details = { documents: rows(['Bylaws', '']), dateGiven: '2026-12-05', givenBy: 'Dana Ruiz', howGiven: 'mail' };
  const base = { signerName: 'Maria Pena', unit: '304', details };
  const refusal = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(StarterInputError);
      return { field: (error as StarterInputError).field, message: (error as Error).message };
    }
    throw new Error('expected a refusal');
  };
  const withDetails = (extra: Record<string, string>) => ({ ...base, details: { ...details, ...extra } });

  it('writes dates out in words and keeps them as typed for the record', () => {
    const { stored, printed } = checkStarterInput(rules, 'condo_718', base);
    expect(printed.dateGiven).toBe('December 5, 2026');
    expect(stored.details.dateGiven).toBe('2026-12-05');
    expect(writeOutDate('2026-02-30')).toBeNull();
  });

  it('keeps list rows, folds each cell to one line, and drops empty rows', () => {
    const { stored } = checkStarterInput(rules, 'condo_718', withDetails({ documents: rows(['  By\nlaws ', ''], ['', ''], ['Rules', '2026']) }));
    expect(JSON.parse(stored.details.documents!)).toEqual([['By laws', ''], ['Rules', '2026']]);
  });

  it('refuses a list that is empty, too long, unreadable, or missing a required value', () => {
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: rows(['', '']) })))).toEqual({
      field: 'documents',
      message: 'Add at least one row to documents given.',
    });
    const nine = JSON.stringify(Array.from({ length: 9 }, (_, i) => [`Document ${i}`, '']));
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: nine }))).message).toBe(
      'Documents given can have at most 8 rows.',
    );
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: 'Bylaws' }))).field).toBe('documents');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: rows(['Bylaws', 'x', 'y']) }))).field).toBe('documents');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: rows(['Bylaws', ''], ['', '2026']) })))).toEqual({
      field: 'documents',
      message: 'Row 2: enter the document.',
    });
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ documents: rows(['x'.repeat(61), '']) }))).message).toBe(
      'Row 1: the document can be at most 60 characters.',
    );
  });

  it('takes an optional detail left empty, and prints the row without it', async () => {
    const { printed } = checkStarterInput(vehicle, 'hoa_720', { signerName: 'Maria Pena', unit: '42', details: { parkingSpace: ' ' } });
    expect(printed.parkingSpace).toBe('');
    const rendered = await renderStarter(
      vehicle,
      { communityType: 'hoa_720', associationName: 'Palm Shores', addressLine: '', contactLine: '', values: printed, draft: true, reference: null },
      fonts,
    );
    expect(texts(rendered)).not.toContain('Assigned space or permit');
    expect(layoutErrors(rendered)).toEqual([]);
  });

  it('refuses a value over its limit, an unknown detail, a missing one, a bad date and a bad choice', () => {
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ givenBy: 'x'.repeat(61) }))).field).toBe('givenBy');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ note: 'x' }))).field).toBe('note');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, details: { dateGiven: '2026-12-05' } })).field).toBe('documents');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ dateGiven: '2026-02-30' }))).field).toBe('dateGiven');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', withDetails({ howGiven: 'pigeon' }))).field).toBe('howGiven');
    expect(
      refusal(() =>
        checkStarterInput(move, 'apartment', {
          ...base,
          details: { moveType: 'sideways', walkDate: '2026-12-01', walkBy: 'Dana', rooms: rows(['Kitchen', 'Fine']) },
        }),
      ).field,
    ).toBe('moveType');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, unit: 'x'.repeat(STARTER_UNIT_MAX + 1) })).field).toBe('unit');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, signerName: '  ' })).field).toBe('signerName');
    expect(refusal(() => checkStarterInput(move, 'condo_718', base)).field).toBeNull();
  });

  it('drops control characters and direction marks, which print nothing', () => {
    const { stored } = checkStarterInput(rules, 'condo_718', {
      ...base,
      unit: '30‮4\u0000',
      details: { ...details, documents: rows(['By\u0007laws\u2066', 'Edition\ud800 1']) },
    });
    expect(stored.unit).toBe('304');
    // A lone surrogate (half a character) arrives escaped inside the JSON list and would print as a box.
    expect(JSON.parse(stored.details.documents!)).toEqual([['Bylaws', 'Edition 1']]);
  });

  it('refuses a character no font can print, naming the field', async () => {
    const { printed } = checkStarterInput(rules, 'condo_718', { ...base, unit: 'שלום' });
    await expect(
      renderStarter(
        rules,
        { communityType: 'condo_718', associationName: 'Sunset Condos', addressLine: '', contactLine: '', values: printed, draft: true, reference: null },
        fonts,
      ),
    ).rejects.toMatchObject({ name: 'StarterInputError', field: 'unit' });
  });

  it('refuses a form that would run past one page', async () => {
    const roomy = {
      ...move,
      details: move.details.map((detail) => (detail.kind === 'list' ? { ...detail, maxRows: 40 } : detail)),
    };
    const { printed } = checkStarterInput(roomy, 'apartment', {
      ...base,
      details: {
        moveType: 'in',
        walkDate: '2026-12-01',
        walkBy: 'Dana',
        rooms: JSON.stringify(Array.from({ length: 30 }, (_, i) => [`Room ${i}`, 'Fine'])),
      },
    });
    await expect(
      renderStarter(
        roomy,
        { communityType: 'apartment', associationName: 'Sunset Ridge', addressLine: '', contactLine: '', values: printed, draft: true, reference: null },
        fonts,
      ),
    ).rejects.toMatchObject({ name: 'StarterInputError', message: expect.stringContaining('past one page') });
  });
});

describe('the text copy for the message', () => {
  it('carries the notes, the facts, each list row and every sentence the resident ticks', () => {
    const rules = STARTER_FORMS[0]!;
    const { printed } = checkStarterInput(rules, 'condo_718', {
      signerName: 'Maria Pena',
      unit: '304',
      details: { documents: rows(['Bylaws', 'October 2019']), dateGiven: '2026-12-05', givenBy: 'Dana Ruiz', howGiven: 'email' },
    });
    expect(starterTextCopy(rules, 'condo_718', 'Sunset Condos', printed)).toBe(
      [
        'The form, as text: Receipt for Association Documents, from Sunset Condos.',
        'Records that you received a copy of the documents listed in Part 2.',
        'Check the list: Compare Part 2 with the copies you have. If one is missing, do not sign; ask the association office for it first.',
        'What this records: Only that you received the documents listed, on the date shown. It does not change them.',
        'After you sign: You can download a copy of the signed form. The association keeps the signed form with its records.',
        'Questions: Ask the association office before you sign.',
        'Part 1, Resident.',
        'Name: Maria Pena',
        'Unit: 304',
        'Part 2, Documents received.',
        'Document: Bylaws, Edition or date: October 2019',
        'Date given: December 5, 2026',
        'Given by: Dana Ruiz',
        'How given: Email',
        'Part 3, Certification and signature.',
        'You tick: I received a copy of each document listed in Part 2.',
        'You sign, and the date you sign is added. Printed name: Maria Pena, Unit 304.',
      ].join('\n'),
    );
  });
});
