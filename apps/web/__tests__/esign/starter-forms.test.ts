/**
 * The starter forms (study: docs/audits/2026-12-05-esign-starter-templates-study.md).
 *
 * Every form, for every kind of community it is offered to, with ordinary
 * values and with every value at its declared maximum, drafted and approved:
 * each field sits on a line or box actually drawn in the PDF, no field grown to
 * the phone's touch floor covers printed words, nothing overlaps, everything is
 * inside the margins, labels are unique, and the form fits one page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CommunityType } from '@propertypro/shared';
import { STARTER_APPROVALS, starterAvailability } from '../../src/lib/esign/starters/approvals';
import { STARTER_FORMS, STARTER_NAME_MAX, STARTER_UNIT_MAX, type StarterDefinition } from '../../src/lib/esign/starters/definitions';
import { wordingFingerprint, wordingHash } from '../../src/lib/esign/starters/fingerprint';
import { checkStarterInput, StarterInputError, writeOutDate, type StarterRawInput } from '../../src/lib/esign/starters/input';
import { renderStarter, type StarterRender } from '../../src/lib/esign/starters/render';
import { starterTextCopy } from '../../src/lib/esign/starters/text-copy';
import { layoutErrors, readBackFieldErrors } from './helpers/starter-checks';

const fontBytes = new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../assets/fonts/DejaVuSans.ttf')));

const ORDINARY_DETAILS: Record<string, string> = {
  documents: 'Declaration of condominium, bylaws, and rules and regulations',
  dateGiven: '2026-12-05',
  items: '2 door keys, 1 pool fob, 1 garage remote',
  moveType: 'in',
  walkDate: '2026-12-01',
  walkBy: 'Dana Ruiz, community manager',
  notes: 'Living room: small scuff on the north wall.\nKitchen: all appliances working.',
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
    else details[detail.key] = detail.options.at(-1)!.value;
  }
  return details;
}

function detailsFor(definition: StarterDefinition, maximum: boolean): Record<string, string> {
  if (maximum) return maximumDetails(definition);
  return Object.fromEntries(definition.details.map((detail) => [detail.key, ORDINARY_DETAILS[detail.key]!]));
}

const LONG_ASSOCIATION = 'The Residences at Grand Bayshore Harbour Condominium Association of Miami, Inc.';
const LONG_ADDRESS = '1200 Brickell Bay Drive, Building 2 Management Office, Miami, FL 33131';

async function draw(definition: StarterDefinition, type: CommunityType, options: { maximum: boolean; draft: boolean }) {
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
      values: printed,
      draft: options.draft,
    },
    fontBytes,
  );
}

const CASES = STARTER_FORMS.flatMap((definition) =>
  definition.types.flatMap((type) =>
    [false, true].flatMap((maximum) =>
      [true, false].map((draft) => ({ definition, type, maximum, draft })),
    ),
  ),
);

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
    '%s passes every layout rule, and every field sits on a drawn mark',
    async (_name, { definition, type, maximum, draft }) => {
      let rendered: StarterRender;
      try {
        rendered = await draw(definition, type, { maximum, draft });
      } catch (error) {
        // The space kept for an attorney's words is drawn only on a draft, so a
        // draft (demo only) may not fit the very longest values. It must then
        // refuse with the one-page message, never draw past the footer. An
        // approved form must always fit.
        expect(draft && maximum, `${definition.key} ${type} did not fit`).toBe(true);
        expect(error).toMatchObject({ name: 'StarterInputError', message: expect.stringContaining('past one page') });
        return;
      }
      expect(layoutErrors(rendered)).toEqual([]);
      expect(await readBackFieldErrors(rendered.fieldsSchema, rendered.pdfBytes)).toEqual([]);
      expect(rendered.layout.bottom).toBeGreaterThanOrEqual(72);
    },
  );

  it('fits every draft at ordinary values, and most drafts at their maximums', async () => {
    let refused = 0;
    for (const { definition, type, maximum, draft } of CASES.filter((c) => c.draft)) {
      try {
        await draw(definition, type, { maximum, draft });
      } catch {
        expect(maximum).toBe(true);
        refused += 1;
      }
    }
    // Pet registration, the only draft with both an attorney space and four typed rows.
    expect(refused).toBeLessThanOrEqual(3);
  });
});

describe('the checks themselves go red', () => {
  let rendered: StarterRender;
  const pet = STARTER_FORMS.find((form) => form.key === 'pet-registration')!;

  it('read-back reports a field moved off its line', async () => {
    rendered = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const moved = structuredClone(rendered.fieldsSchema);
    const field = moved.fields.find((f) => f.id === 'pet_name')!;
    field.y += (40 / 792) * 100;
    const square = moved.fields.find((f) => f.id === 'pet_facts_true')!;
    square.x += (200 / 612) * 100;
    expect(await readBackFieldErrors(moved, rendered.pdfBytes)).toEqual([
      'no drawn mark under pet_name',
      'no drawn mark under pet_facts_true',
    ]);
  });

  it('keep-out reports a field grown over printed words', async () => {
    rendered = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const slot = rendered.layout.slots.get('pet_kind')!;
    // Move the caption under the next field's grown box.
    const caption = rendered.layout.printed.find((mark) => mark.text === "Pet's name")!;
    caption.y = slot.rect.y - 20;
    expect(layoutErrors(rendered).some((error) => error.startsWith('keep-out: pet_kind covers text'))).toBe(true);
  });
});

describe('the draft marking', () => {
  const rules = STARTER_FORMS[0]!;
  const footer = (rendered: StarterRender) =>
    rendered.layout.printed.filter((mark) => mark.text?.startsWith('Form RR-1')).map((mark) => mark.text);

  it('prints the attorney notice on a draft and not on an approved form', async () => {
    const draft = await draw(rules, 'condo_718', { maximum: false, draft: true });
    const approved = await draw(rules, 'condo_718', { maximum: false, draft: false });
    const fingerprint = wordingFingerprint(rules, 'condo_718');
    expect(footer(draft)).toEqual([`Form RR-1, wording ${fingerprint}  ·  DRAFT: wording not yet reviewed by an attorney`]);
    expect(footer(approved)).toEqual([`Form RR-1, wording ${fingerprint}`]);
  });

  it('draws the reserved attorney space only on a draft', async () => {
    const pet = STARTER_FORMS[1]!;
    const draft = await draw(pet, 'condo_718', { maximum: false, draft: true });
    const approved = await draw(pet, 'condo_718', { maximum: false, draft: false });
    expect(draft.layout.printed.some((mark) => mark.kind === 'attorney')).toBe(true);
    expect(approved.layout.printed.some((mark) => mark.kind === 'attorney')).toBe(false);
  });
});

describe('wording fingerprints', () => {
  /**
   * The words an attorney will read. A change to any word of any form changes
   * its fingerprint and turns this red: update the list, and the form needs a
   * new approval before it reaches a real community.
   */
  const EXPECTED: Record<string, string> = {
    'rules-receipt condo_718': '1273375E',
    'rules-receipt hoa_720': 'B3DCCDA9',
    'rules-receipt apartment': '75D81587',
    'pet-registration condo_718': '3FD68168',
    'pet-registration hoa_720': 'DC271F37',
    'pet-registration apartment': 'F940438B',
    'vehicle-registration condo_718': '6371A20F',
    'vehicle-registration hoa_720': '767088FB',
    'vehicle-registration apartment': '0847F797',
    'keys-receipt condo_718': 'ADA67E7D',
    'keys-receipt hoa_720': '3DCA50DB',
    'keys-receipt apartment': '0F8CF570',
    'move-report apartment': 'EFFBE439',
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

  it('change when one word changes, and not when a typed value does', () => {
    const rules = STARTER_FORMS[0]!;
    const reworded = { ...rules, purpose: () => 'Sign this form to show that you received the documents listed on it.' };
    expect(wordingFingerprint(reworded, 'condo_718')).not.toBe(wordingFingerprint(rules, 'condo_718'));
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
  const move = STARTER_FORMS.find((form) => form.key === 'move-report')!;
  const base = { signerName: 'Maria Pena', unit: '304', details: { documents: 'Bylaws', dateGiven: '2026-12-05' } };
  const refusal = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(StarterInputError);
      return { field: (error as StarterInputError).field, message: (error as Error).message };
    }
    throw new Error('expected a refusal');
  };

  it('writes dates out in words and keeps them as typed for the record', () => {
    const { stored, printed } = checkStarterInput(rules, 'condo_718', base);
    expect(printed.dateGiven).toBe('December 5, 2026');
    expect(stored.details.dateGiven).toBe('2026-12-05');
    expect(writeOutDate('2026-02-30')).toBeNull();
  });

  it('refuses a value over its limit, an unknown detail, a missing one, a bad date and a bad choice', () => {
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, details: { ...base.details, documents: 'x'.repeat(241) } })).field).toBe('documents');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, details: { ...base.details, note: 'x' } })).field).toBe('note');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, details: { dateGiven: '2026-12-05' } })).field).toBe('documents');
    expect(refusal(() => checkStarterInput(rules, 'condo_718', { ...base, details: { ...base.details, dateGiven: '2026-02-30' } })).field).toBe('dateGiven');
    expect(
      refusal(() =>
        checkStarterInput(move, 'apartment', {
          ...base,
          details: { moveType: 'sideways', walkDate: '2026-12-01', walkBy: 'Dana', notes: 'Fine' },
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
      unit: '30\u202E4\u0000',
      details: { ...base.details, documents: 'By\u0007laws\u2066' },
    });
    expect(stored.unit).toBe('304');
    expect(stored.details.documents).toBe('Bylaws');
  });

  it('refuses a character the font cannot print, naming the field', async () => {
    const { printed } = checkStarterInput(rules, 'condo_718', { ...base, unit: 'שלום' });
    await expect(
      renderStarter(rules, { communityType: 'condo_718', associationName: 'Sunset Condos', addressLine: '', values: printed, draft: true }, fontBytes),
    ).rejects.toMatchObject({ name: 'StarterInputError', field: 'unit' });
  });

  it('refuses notes that would run past one page', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `R${i}`).join('\n');
    const { printed } = checkStarterInput(move, 'apartment', {
      ...base,
      details: { moveType: 'in', walkDate: '2026-12-01', walkBy: 'Dana', notes: lines },
    });
    await expect(
      renderStarter(move, { communityType: 'apartment', associationName: 'Sunset Ridge', addressLine: '', values: printed, draft: true }, fontBytes),
    ).rejects.toMatchObject({ name: 'StarterInputError', message: expect.stringContaining('past one page') });
  });
});

describe('the text copy for the message', () => {
  it('carries the facts and every sentence the resident ticks', () => {
    const rules = STARTER_FORMS[0]!;
    const { printed } = checkStarterInput(rules, 'condo_718', {
      signerName: 'Maria Pena',
      unit: '304',
      details: { documents: 'Bylaws', dateGiven: '2026-12-05' },
    });
    expect(starterTextCopy(rules, 'condo_718', 'Sunset Condos', printed)).toBe(
      [
        "The form, as text: Receipt for the association's rules, from Sunset Condos.",
        'Sign this form to show that you got a copy of the documents listed on it.',
        'Name: Maria Pena',
        'Unit: 304',
        'Documents (listed by the association): Bylaws',
        'Date given: December 5, 2026',
        'You tick: I got a copy of the documents listed on this form.',
        'You sign, and the date you sign is added.',
      ].join('\n'),
    );
  });
});
