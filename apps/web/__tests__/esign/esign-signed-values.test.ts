import { describe, expect, it, vi } from 'vitest';

vi.mock('@propertypro/email', () => ({}));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminTypedClient: vi.fn() }));

import type { EsignFieldsSchema } from '@propertypro/shared';
import {
  describeField,
  validateFieldsSchema,
  validateSignedValuesForSigner,
} from '../../src/lib/services/esign/helpers';
import { formatEnteredDate, formatSigningDate, parseIsoDate } from '../../src/lib/services/esign/dates';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function schema(...fields: Array<Record<string, unknown>>): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: ['signer'],
    fields: fields.map((field) => ({
      signerRole: 'signer',
      page: 0,
      x: 10,
      y: 10,
      width: 20,
      height: 5,
      required: false,
      ...field,
    })) as EsignFieldsSchema['fields'],
  };
}

function entry(fieldId: string, type: string, value: string) {
  return { fieldId, type, value, signedAt: '2026-11-30T12:00:00.000Z' } as never;
}

function run(fields: EsignFieldsSchema, values: Array<ReturnType<typeof entry>>, options = {}) {
  return validateSignedValuesForSigner(
    { role: 'signer' },
    fields,
    Object.fromEntries(values.map((value, index) => [`k${index}`, value])),
    options,
  );
}

describe('validateSignedValuesForSigner', () => {
  it('drops an empty optional text value instead of refusing it', () => {
    const result = run(schema({ id: 't', type: 'text' }), [entry('t', 'text', '   ')]);
    expect(result).toEqual({});
  });

  it('accepts an all-optional layout submitted with nothing at all', () => {
    expect(run(schema({ id: 't', type: 'text' }, { id: 'c', type: 'checkbox' }), [])).toEqual({});
  });

  it('refuses an empty required value, naming the field by its label and never its id', () => {
    const fields = schema({ id: 'f-9d1c', type: 'text', required: true, label: 'Unit number' });
    expect(() => run(fields, [entry('f-9d1c', 'text', '')])).toThrow('"Unit number" is required.');
    try {
      run(fields, []);
    } catch (error) {
      expect((error as Error).message).not.toContain('f-9d1c');
    }
  });

  it('describes an unlabelled field by its kind and page', () => {
    expect(describeField({ type: 'signature', page: 1, label: undefined })).toBe('Signature on page 2');
    expect(describeField({ type: 'text', page: 0, label: '  ' })).toBe('Text field on page 1');
  });

  it('never puts a field id in the sentence for an unknown or repeated field', () => {
    const fields = schema({ id: 'real-id', type: 'text', label: 'Name' });
    expect(() => run(fields, [entry('ghost-id', 'text', 'x')])).toThrow(/does not belong to this document/);
    try {
      run(fields, [entry('ghost-id', 'text', 'x')]);
    } catch (error) {
      expect((error as Error).message).not.toContain('ghost-id');
    }
    expect(() => run(fields, [entry('real-id', 'text', 'a'), entry('real-id', 'text', 'b')])).toThrow(
      /"Name" was submitted more than once/,
    );
  });

  it('treats an unchecked checkbox as not filled, and refuses it when required', () => {
    const optional = schema({ id: 'c', type: 'checkbox' });
    expect(run(optional, [entry('c', 'checkbox', 'false')])).toEqual({});
    const required = schema({ id: 'c', type: 'checkbox', required: true, label: 'I agree' });
    expect(() => run(required, [entry('c', 'checkbox', 'false')])).toThrow('"I agree" is required.');
    expect(Object.keys(run(required, [entry('c', 'checkbox', 'true')]))).toEqual(['c']);
  });

  it('ignores a client-sent date and stamps the signing date in the community time zone', () => {
    const fields = schema({ id: 'd', type: 'date', required: true });
    // 03:30 UTC on Dec 1 is still the evening of Nov 30 in New York.
    const now = new Date('2026-12-01T03:30:00.000Z');
    const ny = run(fields, [entry('d', 'date', 'Jan 1, 1999')], { now, timeZone: 'America/New_York' });
    expect(ny.d!.value).toBe('November 30, 2026');
    const utc = run(fields, [entry('d', 'date', 'Jan 1, 1999')], { now, timeZone: 'UTC' });
    expect(utc.d!.value).toBe('December 1, 2026');
  });

  it('stamps a date field the client never sent, so a required date cannot be skipped or forged', () => {
    const fields = schema({ id: 'd', type: 'date', required: true });
    const result = run(fields, [], { now: new Date('2026-11-30T15:00:00.000Z'), timeZone: 'America/Chicago' });
    expect(result.d!.value).toBe('November 30, 2026');
  });

  it('accepts a real date_entry and refuses an impossible or malformed one', () => {
    const fields = schema({ id: 'e', type: 'date_entry', label: 'Meeting date' });
    expect(run(fields, [entry('e', 'date_entry', '2026-12-01')]).e!.value).toBe('2026-12-01');
    expect(() => run(fields, [entry('e', 'date_entry', '2026-02-30')])).toThrow('"Meeting date" needs a real date');
    expect(() => run(fields, [entry('e', 'date_entry', 'Dec 1, 2026')])).toThrow('needs a real date');
  });

  it('refuses a signature that is not a PNG data url or is over 400,000 characters', () => {
    const fields = schema({ id: 's', type: 'signature', required: true, label: 'Owner signature' });
    expect(() => run(fields, [entry('s', 'signature', 'sig-data')])).toThrow('"Owner signature" could not be used');
    expect(() => run(fields, [entry('s', 'signature', 'data:image/jpeg;base64,AAAA')])).toThrow('could not be used');
    expect(() => run(fields, [entry('s', 'signature', `data:image/png;base64,${'A'.repeat(400_000)}`)])).toThrow(
      'could not be used',
    );
    expect(Object.keys(run(fields, [entry('s', 'signature', PNG)]))).toEqual(['s']);
  });

  it('collapses line breaks in text so the document font never meets one', () => {
    const fields = schema({ id: 't', type: 'text' });
    expect(run(fields, [entry('t', 'text', ' a\n\n b\t c ')]).t!.value).toBe('a b c');
  });

  it('refuses a mismatched field type with the label', () => {
    const fields = schema({ id: 't', type: 'text', label: 'Name' });
    expect(() => run(fields, [entry('t', 'signature', PNG)])).toThrow(/"Name" was not filled/);
  });
});

describe('dates', () => {
  it('formats the signing day in the given zone and falls back for a bad zone', () => {
    expect(formatSigningDate(new Date('2026-11-30T20:00:00Z'), 'America/New_York')).toBe('November 30, 2026');
    expect(formatSigningDate(new Date('2026-11-30T20:00:00Z'), 'Not/AZone')).toBe('November 30, 2026');
  });

  it('validates and prints entered dates', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
    expect(formatEnteredDate('2026-12-01')).toBe('December 1, 2026');
    expect(formatEnteredDate('not a date')).toBe('not a date');
  });
});

describe('validateFieldsSchema: field ids', () => {
  it.each([
    ['an empty id', ''],
    ['a blank id', '   '],
    ['__proto__', '__proto__'],
  ])('refuses %s, which a signed value could be filed under wrongly', (_label, id) => {
    expect(() => validateFieldsSchema(schema({ id, type: 'text' }))).toThrow(/needs its own id/);
  });

  it('refuses two fields with the same id, even for different roles', () => {
    const layout = schema({ id: 'a', type: 'text' }, { id: 'a', type: 'text', y: 30 });
    expect(() => validateFieldsSchema(layout)).toThrow('Two fields share the same id.');
    const twoRoles = {
      ...layout,
      signerRoles: ['signer', 'witness'],
      fields: layout.fields.map((field, i) => (i === 1 ? { ...field, signerRole: 'witness' } : field)),
    } as EsignFieldsSchema;
    expect(() => validateFieldsSchema(twoRoles)).toThrow('Two fields share the same id.');
  });

  it('accepts distinct ids, and ids that merely look like object members', () => {
    expect(() =>
      validateFieldsSchema(schema({ id: 'a', type: 'text' }, { id: 'constructor', type: 'text', y: 30 })),
    ).not.toThrow();
  });

  it('refuses more than 500 fields, and accepts exactly 500', () => {
    const many = (count: number) =>
      schema(...Array.from({ length: count }, (_, i) => ({ id: `f${i}`, type: 'text', x: 0, y: 0, width: 1, height: 1 })));
    expect(() => validateFieldsSchema(many(500))).not.toThrow();
    expect(() => validateFieldsSchema(many(501))).toThrow('at most 500 fields');
  });
});

describe('validateSignedValuesForSigner: what counts as text', () => {
  it('treats text of only invisible characters as empty, so a required field is not satisfied by it', () => {
    const fields = schema({ id: 't', type: 'text', required: true, label: 'Printed name' });
    for (const invisible of ['\u200B', '\u200D\u2060', '\u0007', '\uFEFF \u00AD', ' \t\n ']) {
      expect(() => run(fields, [entry('t', 'text', invisible)])).toThrow('"Printed name" is required.');
    }
  });

  it('drops invisible characters from text that has visible ones', () => {
    const result = run(schema({ id: 't', type: 'text' }), [entry('t', 'text', 'A\u200Bda\u0007  Lovelace')]);
    expect(result.t!.value).toBe('Ada Lovelace');
  });

  it('refuses more than 10,000 characters of text across all fields', () => {
    const ids = Array.from({ length: 11 }, (_, i) => `t${i}`);
    const fields = schema(...ids.map((id, i) => ({ id, type: 'text', y: 5 + i * 6 })));
    const eleven = ids.map((id) => entry(id, 'text', 'x'.repeat(1000)));
    expect(() => run(fields, eleven)).toThrow('too much text');
    expect(() => run(fields, eleven.slice(0, 10))).not.toThrow();
  });

  it('files values in the output even when a field id looks like an object member', () => {
    const result = run(schema({ id: 'constructor', type: 'text' }), [entry('constructor', 'text', 'ok')]);
    expect(Object.keys(result)).toEqual(['constructor']);
    expect(result.constructor).toMatchObject({ value: 'ok' });
  });

  it('refuses a stored layout whose field ids repeat within a role, rather than guess which is meant', () => {
    const broken = schema({ id: 'a', type: 'text' }, { id: 'a', type: 'text', y: 30 });
    expect(() => run(broken, [entry('a', 'text', 'x')])).toThrow('set up incorrectly');
  });
});
