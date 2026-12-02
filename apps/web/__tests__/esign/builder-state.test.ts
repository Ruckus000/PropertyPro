/**
 * The e-sign builder's state machine.
 *
 * One stepped flow serves every creation path, because they are the same act
 * with a different ending (design prototype `pp-esign-editor.js`):
 *
 *   Document → Recipients   → Place fields → Review & send    (one-off)
 *   Document → Signer roles → Place fields → Save template    (template)
 *
 * The gating lives here rather than in the component so it can be tested
 * without a DOM, and so both modes provably share one rule set.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_RECIPIENTS,
  addField,
  addRecipient,
  applyFieldPatch,
  builderSnapshot,
  canReachStep,
  clearFields,
  createBuilderState,
  fieldsForRecipient,
  fieldsSchemasEqual,
  gateReason,
  moveRecipient,
  recipientsWithoutFields,
  removeRecipient,
  toFieldsSchema,
  updateRecipient,
  type BuilderState,
} from '@/lib/esign/builder-state';

const DOC = {
  sourceDocumentPath: 'communities/1/esign-templates/abc-proxy.pdf',
  name: 'Limited proxy.pdf',
  pdfUrl: 'https://signed.example/proxy.pdf',
};

/** A send-mode state with a document and one complete recipient. */
function sendWithRecipient() {
  let s = createBuilderState('send');
  s = { ...s, document: DOC };
  s = updateRecipient(s, s.recipients[0]!.id, { name: 'Alice Owner', email: 'alice@test.com' });
  return s;
}

describe('createBuilderState', () => {
  it('starts a send on step 1 with one blank recipient', () => {
    const s = createBuilderState('send');
    expect(s.mode).toBe('send');
    expect(s.step).toBe(1);
    expect(s.document).toBeNull();
    expect(s.recipients).toHaveLength(1);
    expect(s.recipients[0]).toMatchObject({ name: '', email: '' });
  });

  it('starts a template with one signer role and no delivery settings to fill in', () => {
    const s = createBuilderState('template');
    expect(s.mode).toBe('template');
    expect(s.recipients).toHaveLength(1);
    expect(s.recipients[0]!.role).toBe('owner');
  });
});

describe('canReachStep', () => {
  it('always allows step 1', () => {
    expect(canReachStep(createBuilderState('send'), 1)).toBe(true);
  });

  it('refuses the recipients step until a document is chosen', () => {
    const s = createBuilderState('send');
    expect(canReachStep(s, 2)).toBe(false);
    expect(canReachStep({ ...s, document: DOC }, 2)).toBe(true);
  });

  it('refuses field placement until every recipient has a name and a real email', () => {
    let s: BuilderState = { ...createBuilderState('send'), document: DOC };
    expect(canReachStep(s, 3)).toBe(false);

    s = updateRecipient(s, s.recipients[0]!.id, { name: 'Alice Owner', email: 'not-an-email' });
    expect(canReachStep(s, 3)).toBe(false);

    s = updateRecipient(s, s.recipients[0]!.id, { email: 'alice@test.com' });
    expect(canReachStep(s, 3)).toBe(true);
  });

  it('a template needs only a role, never a name or an email', () => {
    // Real people are named when the template is sent.
    let s: BuilderState = { ...createBuilderState('template'), document: DOC };
    expect(canReachStep(s, 3)).toBe(true);

    s = updateRecipient(s, s.recipients[0]!.id, { role: '  ' });
    expect(canReachStep(s, 3)).toBe(false);
  });

  it('refuses review until at least one field is placed', () => {
    const s = sendWithRecipient();
    expect(canReachStep(s, 4)).toBe(false);
  });

  it('refuses review while any recipient has no field of their own', () => {
    // A signer with no field cannot sign, and the request would strand them.
    let s = sendWithRecipient();
    s = addRecipient(s);
    s = updateRecipient(s, s.recipients[1]!.id, { name: 'Wendy Witness', email: 'w@test.com' });
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 10, y: 10 });

    expect(recipientsWithoutFields(s).map((r) => r.name)).toEqual(['Wendy Witness']);
    expect(canReachStep(s, 4)).toBe(false);

    s = addField(s, { recipientId: s.recipients[1]!.id, type: 'signature', page: 0, x: 10, y: 40 });
    expect(canReachStep(s, 4)).toBe(true);
  });

  it('a later step being reachable implies every earlier one is', () => {
    let s = sendWithRecipient();
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 10, y: 10 });
    expect([1, 2, 3, 4].map((n) => canReachStep(s, n as 1 | 2 | 3 | 4))).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});

describe('gateReason', () => {
  it('says what is missing rather than only disabling the button', () => {
    const blank = createBuilderState('send');
    expect(gateReason(blank)).toMatch(/document/i);

    const withDoc = { ...blank, document: DOC };
    expect(gateReason(withDoc)).toMatch(/name and an email/i);

    const templateDoc = { ...createBuilderState('template'), document: DOC };
    expect(gateReason({ ...templateDoc, step: 3 })).toMatch(/at least one field/i);
  });

  it('names the recipients who still have no field', () => {
    let s = sendWithRecipient();
    s = { ...s, step: 3 };
    s = addRecipient(s);
    s = updateRecipient(s, s.recipients[1]!.id, { name: 'Wendy Witness', email: 'w@test.com' });
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 10, y: 10 });

    expect(gateReason(s)).toContain('Wendy Witness');
  });
});

describe('recipients', () => {
  it('caps recipients at the route’s own signer limit', () => {
    let s = createBuilderState('send');
    for (let i = s.recipients.length; i < MAX_RECIPIENTS; i += 1) {
      s = addRecipient(s);
    }
    expect(s.recipients).toHaveLength(MAX_RECIPIENTS);

    const overflowed = addRecipient(s);
    expect(overflowed.recipients).toHaveLength(MAX_RECIPIENTS);
    expect(overflowed).toBe(s);
  });

  it('removing a recipient takes their fields with them', () => {
    let s = sendWithRecipient();
    s = addRecipient(s);
    const [first, second] = s.recipients;
    s = addField(s, { recipientId: first!.id, type: 'signature', page: 0, x: 10, y: 10 });
    s = addField(s, { recipientId: second!.id, type: 'date', page: 0, x: 50, y: 10 });

    s = removeRecipient(s, second!.id);

    expect(s.recipients).toHaveLength(1);
    expect(s.fields).toHaveLength(1);
    expect(fieldsForRecipient(s, first!.id)).toHaveLength(1);
  });

  it('never removes the last recipient', () => {
    const s = sendWithRecipient();
    expect(removeRecipient(s, s.recipients[0]!.id).recipients).toHaveLength(1);
  });
});

describe('addField', () => {
  it('centres the field on the click and keeps it inside the page', () => {
    let s = sendWithRecipient();
    // A signature defaults to 20 wide, so a click at x=5 would start at -5.
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 5, y: 2 });

    const f = s.fields[0]!;
    expect(f.x).toBe(0);
    expect(f.y).toBe(0);
    expect(f.x + f.width).toBeLessThanOrEqual(100);
  });

  it('clamps a field placed against the far edge', () => {
    let s = sendWithRecipient();
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 1, x: 99, y: 99 });

    const f = s.fields[0]!;
    expect(f.x + f.width).toBeLessThanOrEqual(100);
    expect(f.y + f.height).toBeLessThanOrEqual(100);
    expect(f.page).toBe(1);
  });
});

describe('toFieldsSchema', () => {
  it('addresses fields by signer ROLE, which is what the API stores', () => {
    let s = sendWithRecipient();
    s = updateRecipient(s, s.recipients[0]!.id, { role: 'owner' });
    s = addRecipient(s);
    s = updateRecipient(s, s.recipients[1]!.id, {
      name: 'Wendy',
      email: 'w@test.com',
      role: 'witness',
    });
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 10, y: 10 });
    s = addField(s, { recipientId: s.recipients[1]!.id, type: 'date', page: 0, x: 10, y: 40 });

    const schema = toFieldsSchema(s);

    expect(schema.version).toBe(1);
    expect(schema.signerRoles).toEqual(['owner', 'witness']);
    expect(schema.fields.map((f) => f.signerRole)).toEqual(['owner', 'witness']);
    // Every field's role must be one the schema declares, or the API rejects it.
    for (const f of schema.fields) {
      expect(schema.signerRoles).toContain(f.signerRole);
    }
  });

  it('refuses two recipients who share a role, however it is spelled, instead of merging them', () => {
    let s = sendWithRecipient();
    s = updateRecipient(s, s.recipients[0]!.id, { role: 'owner' });
    s = addRecipient(s);
    s = updateRecipient(s, s.recipients[1]!.id, {
      name: 'Bob',
      email: 'b@test.com',
      role: ' Owner ',
    });
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 0, x: 10, y: 10 });
    s = addField(s, { recipientId: s.recipients[1]!.id, type: 'signature', page: 0, x: 10, y: 40 });

    expect(gateReason(s)).toBe('Two recipients have the role "Owner". Give each a different role.');
    expect(canReachStep(s, 3)).toBe(false);
    expect(canReachStep(s, 4)).toBe(false);

    s = updateRecipient(s, s.recipients[1]!.id, { role: 'witness' });
    expect(gateReason(s)).toBeNull();
    expect(toFieldsSchema(s).signerRoles).toEqual(['owner', 'witness']);
  });
});

describe('default roles', () => {
  it('never hands out a role someone already holds', () => {
    // Counting by position gave signer_2 twice: remove the first, add one.
    let s = createBuilderState('send');
    s = addRecipient(s);
    expect(s.recipients.map((r) => r.role)).toEqual(['owner', 'signer_2']);

    s = removeRecipient(s, s.recipients[0]!.id);
    s = addRecipient(s);
    const roles = s.recipients.map((r) => r.role);
    expect(new Set(roles).size).toBe(roles.length);
    expect(roles).toEqual(['signer_2', 'signer_3']);
  });

  it('reuses the lowest free number', () => {
    let s = createBuilderState('send');
    s = addRecipient(s);
    s = addRecipient(s);
    s = removeRecipient(s, s.recipients[1]!.id);
    s = addRecipient(s);
    expect(s.recipients.map((r) => r.role)).toEqual(['owner', 'signer_3', 'signer_2']);
  });
});

describe('field defaults', () => {
  it('makes a checkbox optional and everything else required', () => {
    let s = sendWithRecipient();
    const recipientId = s.recipients[0]!.id;
    for (const type of ['signature', 'initials', 'date', 'date_entry', 'text', 'checkbox'] as const) {
      s = addField(s, { recipientId, type, page: 0, x: 50, y: 50 });
    }
    const required = Object.fromEntries(s.fields.map((f) => [f.type, f.required]));
    expect(required).toEqual({
      signature: true,
      initials: true,
      date: true,
      date_entry: true,
      text: true,
      checkbox: false,
    });
  });

  it('lets the caller choose the id so it can select what it placed', () => {
    const s = addField(sendWithRecipient(), {
      id: 'fixed',
      recipientId: sendWithRecipient().recipients[0]!.id,
      type: 'text',
      page: 0,
      x: 50,
      y: 50,
    });
    expect(s.fields[0]!.id).toBe('fixed');
  });
});

describe('moveRecipient', () => {
  it('moves a recipient one place and stops at the ends', () => {
    let s = createBuilderState('send');
    s = addRecipient(s);
    s = addRecipient(s);
    const [a, b, c] = s.recipients.map((r) => r.id) as [string, string, string];

    s = moveRecipient(s, c, 'up');
    expect(s.recipients.map((r) => r.id)).toEqual([a, c, b]);
    s = moveRecipient(s, a, 'up');
    expect(s.recipients.map((r) => r.id)).toEqual([a, c, b]);
    s = moveRecipient(s, b, 'down');
    expect(s.recipients.map((r) => r.id)).toEqual([a, c, b]);
    s = moveRecipient(s, a, 'down');
    expect(s.recipients.map((r) => r.id)).toEqual([c, a, b]);
  });
});

describe('clearFields', () => {
  it('drops every field and keeps the recipients', () => {
    let s = sendWithRecipient();
    s = addField(s, { recipientId: s.recipients[0]!.id, type: 'signature', page: 3, x: 10, y: 10 });
    s = clearFields(s);
    expect(s.fields).toEqual([]);
    expect(s.recipients).toHaveLength(1);
  });
});

describe('applyFieldPatch', () => {
  const field = {
    id: 'f',
    type: 'text' as const,
    signerRole: 'r',
    page: 0,
    x: 80,
    y: 10,
    width: 10,
    height: 5,
    required: true,
  };

  it('keeps a widened field on the page by moving it left', () => {
    const next = applyFieldPatch(field, { width: 40 });
    expect(next.width).toBe(40);
    expect(next.x).toBe(60);
  });

  it('refuses a size below one percent or above the page', () => {
    expect(applyFieldPatch(field, { width: 0, height: -3 })).toMatchObject({ width: 1, height: 1 });
    expect(applyFieldPatch(field, { height: 500 }).height).toBe(100);
  });

  it('removes the label when it is cleared, and keeps required as given', () => {
    const labelled = applyFieldPatch(field, { label: 'Unit' });
    expect(labelled.label).toBe('Unit');
    expect('label' in applyFieldPatch(labelled, { label: '  ' })).toBe(false);
    expect(applyFieldPatch(field, { required: false }).required).toBe(false);
  });

  it('changes a date between the date signed and a date to fill in, and the date signed is always required', () => {
    const entry = { ...field, type: 'date_entry' as const, required: false };
    expect(applyFieldPatch(entry, { type: 'date' })).toMatchObject({ type: 'date', required: true });
    expect(applyFieldPatch({ ...entry, type: 'date', required: true }, { type: 'date_entry' }).type).toBe('date_entry');
  });
});

describe('fieldsSchemasEqual', () => {
  const schema = {
    version: 1 as const,
    signerRoles: ['owner', 'witness'],
    fields: [
      { id: 'a', type: 'signature' as const, signerRole: 'owner', page: 0, x: 1, y: 2, width: 3, height: 4, required: true },
      { id: 'b', type: 'text' as const, signerRole: 'witness', page: 1, x: 1, y: 2, width: 3, height: 4, required: false, label: 'Unit' },
    ],
  };

  it('treats the same layout as equal whatever order the database returns its keys in', () => {
    // Postgres jsonb hands the keys back in its own order, which made a plain
    // JSON.stringify comparison false for a template nobody touched.
    const reordered = JSON.parse(
      JSON.stringify({
        fields: [...schema.fields].reverse().map((f) => ({ ...f, height: f.height, x: f.x })),
        signerRoles: ['witness', 'owner'],
        version: 1,
      }),
    );
    expect(fieldsSchemasEqual(schema, reordered)).toBe(true);
  });

  it('notices a moved field, a changed requirement and a new label', () => {
    const moved = { ...schema, fields: [{ ...schema.fields[0]!, x: 2 }, schema.fields[1]!] };
    const optional = { ...schema, fields: [{ ...schema.fields[0]!, required: false }, schema.fields[1]!] };
    const relabelled = { ...schema, fields: [schema.fields[0]!, { ...schema.fields[1]!, label: 'Lot' }] };
    expect(fieldsSchemasEqual(schema, moved)).toBe(false);
    expect(fieldsSchemasEqual(schema, optional)).toBe(false);
    expect(fieldsSchemasEqual(schema, relabelled)).toBe(false);
  });
});

describe('builderSnapshot', () => {
  it('is unchanged by the ids that are made up fresh each time, and changed by real work', () => {
    const a = createBuilderState('send');
    const b = createBuilderState('send');
    expect(builderSnapshot(a)).toBe(builderSnapshot(b));
    expect(builderSnapshot(updateRecipient(a, a.recipients[0]!.id, { name: 'Ann' }))).not.toBe(
      builderSnapshot(b),
    );
  });
});

describe('the emailed code setting', () => {
  it('starts off, and a change to it is a change the author made', () => {
    const state = createBuilderState('send');
    expect(state.requireCode).toBe(false);
    expect(builderSnapshot({ ...state, requireCode: true })).not.toBe(builderSnapshot(state));
  });
});
