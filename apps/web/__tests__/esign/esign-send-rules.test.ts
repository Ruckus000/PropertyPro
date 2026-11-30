/**
 * What the service refuses before a request goes out or a template is saved,
 * and how a send is written: in one transaction, titled, with its emails after
 * the commit.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { EsignFieldsSchema } from '@propertypro/shared';

const m = vi.hoisted(() => {
  const tables = {
    templates: { id: Symbol('t.id'), status: Symbol('t.status'), templateType: Symbol('t.type') },
    submissions: { id: Symbol('s.id'), status: Symbol('s.status') },
    signers: { id: Symbol('g.id'), submissionId: Symbol('g.sub') },
    events: { id: Symbol('e.id') },
    userRoles: { userId: Symbol('r.user'), role: Symbol('r.role') },
    users: { id: Symbol('u.id') },
    communities: { id: Symbol('c.id') },
  };
  return {
    tables,
    createScopedClient: vi.fn(),
    logAuditEvent: vi.fn(),
    sendBulk: vi.fn(),
    invitation: vi.fn(() => ({ type: 'invite' })),
  };
});

vi.mock('@propertypro/db', () => ({
  createScopedClient: m.createScopedClient,
  esignTemplates: m.tables.templates,
  esignSubmissions: m.tables.submissions,
  esignSigners: m.tables.signers,
  esignEvents: m.tables.events,
  userRoles: m.tables.userRoles,
  users: m.tables.users,
  communities: m.tables.communities,
  logAuditEvent: m.logAuditEvent,
}));
vi.mock('@propertypro/db/filters', () => ({
  eq: (...a: unknown[]) => ({ eq: a }),
  and: (...a: unknown[]) => ({ and: a }),
  inArray: (...a: unknown[]) => ({ inArray: a }),
  or: (...a: unknown[]) => ({ or: a }),
}));
vi.mock('@propertypro/db/unsafe', () => ({ createUnscopedClient: vi.fn() }));
vi.mock('../../src/lib/services/esign-pdf-service', () => ({
  flattenSignedPdf: vi.fn(),
  computeDocumentHash: vi.fn(),
  uploadSignedDocument: vi.fn(),
}));
vi.mock('@propertypro/email', () => ({
  sendEmail: vi.fn(),
  sendBulkEmail: m.sendBulk,
  EsignInvitationEmail: m.invitation,
  EsignReminderEmail: vi.fn(),
}));

import {
  createSubmission,
  createTemplate,
  findReplayedSubmission,
  listSubmissions,
  listTemplates,
  updateTemplate,
} from '../../src/lib/services/esign-service';

const schemaFor = (roles: string[], fieldRoles = roles): EsignFieldsSchema => ({
  version: 1,
  signerRoles: roles,
  fields: fieldRoles.map((role, i) => ({
    id: `f${i}`,
    type: 'signature' as const,
    signerRole: role,
    page: 0,
    x: 1,
    y: 1 + i * 10,
    width: 10,
    height: 5,
    required: true,
  })),
});

const TEMPLATE = {
  id: 3,
  name: 'Limited proxy',
  status: 'active',
  sourceDocumentPath: 'communities/1/esign-templates/p.pdf',
  fieldsSchema: schemaFor(['owner', 'witness']),
};

/**
 * A scoped client whose selects return `rows` and whose transaction can be made
 * to fail. The transaction hands its callback `tx`, a client of its own, and each
 * insert records which of the two it went through, so a write that was meant to
 * commit with the request but went round the transaction shows up.
 */
function scopedClient(
  opts: {
    template?: unknown;
    txFails?: boolean;
    txError?: unknown;
    existing?: { submission: unknown; signers: unknown[] };
    order?: string[];
    timezone?: string | null;
  } = {},
) {
  const order = opts.order ?? [];
  const inserts: Array<{ table: unknown; data: unknown; viaTx: boolean }> = [];
  const insertVia = (viaTx: boolean) =>
    vi.fn(async (table: unknown, data: unknown) => {
      inserts.push({ table, data, viaTx });
      order.push('insert');
      if (Array.isArray(data)) return data.map((d, i) => ({ id: i + 1, ...(d as object) }));
      return [{ id: 77, externalId: 'ext-77', signingOrder: 'parallel', ...(data as object) }];
    });
  // The audit row goes through the transaction's own client, so it commits with the request.
  const tx = {
    insert: insertVia(true),
    logAudit: vi.fn(async (params: Record<string, unknown>) => m.logAuditEvent({ ...params, communityId: 1 })),
  };
  const client: Record<string, unknown> = {
    selectFrom: vi.fn(async (table: unknown) => {
      if (opts.existing && table === m.tables.submissions) return [opts.existing.submission];
      if (opts.existing && table === m.tables.signers) return opts.existing.signers;
      if (table === m.tables.userRoles) return [{ userId: 'u', role: 'root_manager' }];
      if (table === m.tables.users) return [{ id: 'u', fullName: 'Jane Admin', email: 'j@x.com' }];
      if (table === m.tables.communities) {
        return [{ id: 1, name: 'Sunset Condos', timezone: opts.timezone ?? 'America/New_York' }];
      }
      return [opts.template ?? TEMPLATE];
    }),
    insert: insertVia(false),
    update: vi.fn(async (_t: unknown, data: unknown) => [{ id: 3, ...(data as object) }]),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      order.push('tx:start');
      if (opts.txError) throw opts.txError;
      if (opts.txFails) throw new Error('signer insert failed');
      const out = await fn(tx);
      order.push('tx:commit');
      return out;
    }),
  };
  return { client, tx, inserts, order };
}

const two = [
  { email: 'a@x.com', name: 'Ann Alvarez', role: 'owner', sortOrder: 0 },
  { email: 'b@x.com', name: 'Bob Brown', role: 'witness', sortOrder: 1 },
];

const base = { signers: two, signingOrder: 'parallel' as const, sendEmail: false };

beforeEach(() => {
  vi.clearAllMocks();
  m.logAuditEvent.mockResolvedValue(undefined);
  m.sendBulk.mockImplementation(async (requests: unknown[]) => ({
    results: requests.map(() => ({ success: true, id: 'e' })),
    successCount: requests.length,
    failureCount: 0,
  }));
});

describe('createSubmission refuses what could never be completed', () => {
  it('two signers with one role', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', {
        ...base,
        templateId: 3,
        signers: [two[0]!, { ...two[1]!, role: 'owner' }],
      }),
    ).rejects.toThrow(/Two signers have the role/);
  });

  it('a layout that declares one role twice', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', {
        ...base,
        document: { name: 'D', sourceDocumentPath: 'p', fieldsSchema: schemaFor(['owner', 'owner']) },
        signers: [two[0]!],
      }),
    ).rejects.toThrow(/Two signers have the role "owner"/);
  });

  it('a signer whose role has no field', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', {
        ...base,
        document: {
          name: 'D',
          sourceDocumentPath: 'p',
          fieldsSchema: schemaFor(['owner', 'witness'], ['owner']),
        },
      }),
    ).rejects.toThrow('Bob Brown has no field to fill in. Add one, or remove them.');
  });

  it('a layout with fields for a role that no signer holds, naming the role', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', {
        ...base,
        document: { name: 'D', sourceDocumentPath: 'p', fieldsSchema: schemaFor(['owner', 'witness']) },
        signers: [two[0]!],
      }),
    ).rejects.toThrow(
      'The "witness" role has fields to fill in but no signer. Add a signer for it, or remove its fields.',
    );
  });

  it('a layout whose field ids repeat, whether it came with the request or from a template', async () => {
    const repeated = schemaFor(['owner', 'witness']);
    repeated.fields[1]!.id = repeated.fields[0]!.id;
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', {
        ...base,
        document: { name: 'D', sourceDocumentPath: 'p', fieldsSchema: repeated },
      }),
    ).rejects.toThrow('Two fields share the same id.');

    m.createScopedClient.mockReturnValue(
      scopedClient({ template: { ...TEMPLATE, fieldsSchema: repeated } }).client,
    );
    await expect(createSubmission(1, 'u', { ...base, templateId: 3 })).rejects.toThrow(
      'Two fields share the same id.',
    );
  });

  it('an expiry that has already passed', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    await expect(
      createSubmission(1, 'u', { ...base, templateId: 3, expiresAt: '2020-01-01T00:00:00.000Z' }),
    ).rejects.toThrow(/expiry date has already passed/);
  });

  it('an archived template', async () => {
    m.createScopedClient.mockReturnValue(
      scopedClient({ template: { ...TEMPLATE, status: 'archived' } }).client,
    );
    await expect(createSubmission(1, 'u', { ...base, templateId: 3 })).rejects.toThrow(
      'This template is archived. Restore it before sending.',
    );
  });
});

describe('createSubmission uses the template the caller already checked', () => {
  it('without reading it a second time', async () => {
    const a = scopedClient({ template: { ...TEMPLATE, name: 'Read again' } });
    m.createScopedClient.mockReturnValue(a.client);
    await createSubmission(1, 'u', { ...base, templateId: 3 }, null, { template: TEMPLATE as never });
    expect(a.client.selectFrom).not.toHaveBeenCalled();
    expect(a.inserts[0]!.data).toMatchObject({ templateId: 3, sourceDocumentPath: TEMPLATE.sourceDocumentPath });
  });

  it('reads it when the caller did not pass one', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    await createSubmission(1, 'u', { ...base, templateId: 3 });
    expect(a.client.selectFrom).toHaveBeenCalledTimes(1);
  });
});

describe('createSubmission writes the request', () => {
  it('titles a one-off with its document name, and a typed subject wins', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    const doc = { name: 'Unit 4B proxy', sourceDocumentPath: 'p', fieldsSchema: schemaFor(['owner', 'witness']) };
    await createSubmission(1, 'u', { ...base, document: doc });
    expect(a.inserts[0]!.data).toMatchObject({ messageSubject: 'Unit 4B proxy', templateId: null });

    const b = scopedClient();
    m.createScopedClient.mockReturnValue(b.client);
    await createSubmission(1, 'u', { ...base, document: doc, messageSubject: 'Please sign' });
    expect(b.inserts[0]!.data).toMatchObject({ messageSubject: 'Please sign' });
  });

  it('leaves a template send untitled, since the template names it', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    await createSubmission(1, 'u', { ...base, templateId: 3 });
    expect(a.inserts[0]!.data).toMatchObject({ messageSubject: null, templateId: 3 });
  });

  it('writes the request, signers and first event in one transaction, then emails after the commit', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    m.sendBulk.mockImplementation(async (requests: unknown[]) => {
      a.order.push('email');
      return {
        results: requests.map(() => ({ success: true, id: 'e' })),
        successCount: requests.length,
        failureCount: 0,
      };
    });
    m.logAuditEvent.mockImplementation(async () => {
      a.order.push('audit');
    });

    await createSubmission(1, 'u', { ...base, templateId: 3, sendEmail: true });

    // The audit row commits with the request; then one batch for both signers,
    // then the record of how it went (events are written outside the transaction).
    expect(a.order).toEqual([
      'tx:start', 'insert', 'insert', 'insert', 'audit', 'tx:commit', 'email', 'insert',
    ]);
    expect(a.inserts.map((i) => i.table)).toEqual([
      m.tables.submissions, m.tables.signers, m.tables.events, m.tables.events,
    ]);
    // The first three through the transaction's own client, none round it; the
    // outcome events are the only write after the commit.
    expect(a.inserts.map((i) => i.viaTx)).toEqual([true, true, true, false]);
    expect(a.client.insert).toHaveBeenCalledTimes(1);
  });

  it('sends no email, and writes no audit entry, when the transaction fails', async () => {
    m.createScopedClient.mockReturnValue(scopedClient({ txFails: true }).client);
    await expect(createSubmission(1, 'u', { ...base, templateId: 3, sendEmail: true })).rejects.toThrow(
      'signer insert failed',
    );
    expect(m.sendBulk).not.toHaveBeenCalled();
    expect(m.logAuditEvent).not.toHaveBeenCalled();
  });

  it('sends nothing, and commits nothing, when the audit row cannot be written', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    m.logAuditEvent.mockRejectedValueOnce(new Error('audit down'));
    await expect(createSubmission(1, 'u', { ...base, templateId: 3, sendEmail: true })).rejects.toThrow('audit down');
    expect(a.order).not.toContain('tx:commit');
    expect(m.sendBulk).not.toHaveBeenCalled();
  });

  it('prints the expiry in the community time zone, not as an ISO string or the server clock', async () => {
    // Auckland is far enough from UTC and from any developer's machine that a
    // formatter left on the server's zone cannot match by accident.
    const a = scopedClient({ timezone: 'Pacific/Auckland' });
    m.createScopedClient.mockReturnValue(a.client);
    const expiresAt = new Date(Date.now() + 5 * 24 * 3600 * 1000);

    await createSubmission(1, 'u', { ...base, templateId: 3, sendEmail: true, expiresAt: expiresAt.toISOString() });

    const printed = (m.invitation.mock.calls[0] as unknown as [{ expiresAt: string }])[0].expiresAt;
    expect(printed).toBe(
      new Intl.DateTimeFormat('en-US', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'Pacific/Auckland',
      }).format(expiresAt),
    );
    expect(printed).not.toMatch(/T\d\d:\d\d/);
  });
});

describe('one press of Send is one request', () => {
  const KEY = '3f1c2a1e-6c1c-4f6e-9a55-0d7a1f2f9a10';
  const duplicate = (constraint = 'esign_submissions_external_id_unique') =>
    Object.assign(new Error('drizzle wrapped'), { cause: { code: '23505', constraint_name: constraint } });
  const externalIdOf = (a: ReturnType<typeof scopedClient>) =>
    (a.inserts[0]!.data as { externalId: string }).externalId;

  it('derives the same external id from the same key, person and community, in the shape of a uuid', async () => {
    const first = scopedClient();
    m.createScopedClient.mockReturnValue(first.client);
    await createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY });
    const second = scopedClient();
    m.createScopedClient.mockReturnValue(second.client);
    await createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY });
    expect(externalIdOf(first)).toBe(externalIdOf(second));
    expect(externalIdOf(first)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('gives another person, another community or another key their own request', async () => {
    const ids = new Set<string>();
    for (const [community, user, key] of [
      [1, 'u', KEY],
      [1, 'someone-else', KEY],
      [2, 'u', KEY],
      [1, 'u', '9a1c2a1e-6c1c-4f6e-9a55-0d7a1f2f9a10'],
    ] as const) {
      const a = scopedClient();
      m.createScopedClient.mockReturnValue(a.client);
      await createSubmission(community, user, { ...base, templateId: 3, requestKey: key });
      ids.add(externalIdOf(a));
    }
    expect(ids.size).toBe(4);
  });

  it('makes a random external id when there is no key', async () => {
    const first = scopedClient();
    m.createScopedClient.mockReturnValue(first.client);
    await createSubmission(1, 'u', { ...base, templateId: 3 });
    const second = scopedClient();
    m.createScopedClient.mockReturnValue(second.client);
    await createSubmission(1, 'u', { ...base, templateId: 3 });
    expect(externalIdOf(first)).not.toBe(externalIdOf(second));
  });

  it('returns the request the first press made, with no email, event or audit row of its own', async () => {
    const existing = { submission: { id: 9, externalId: 'x', createdBy: 'u' }, signers: [{ id: 1 }, { id: 2 }] };
    const a = scopedClient({ txError: duplicate(), existing });
    m.createScopedClient.mockReturnValue(a.client);

    const result = await createSubmission(1, 'u', { ...base, templateId: 3, sendEmail: true, requestKey: KEY });

    expect(result).toMatchObject({ replayed: true, delivery: null, submission: { id: 9 }, signers: [{ id: 1 }, { id: 2 }] });
    expect(m.sendBulk).not.toHaveBeenCalled();
    expect(m.logAuditEvent).not.toHaveBeenCalled();
    expect(a.client.insert).not.toHaveBeenCalled();
  });

  it('looks the earlier request up by its id AND its creator, in this community only', async () => {
    const existing = { submission: { id: 9 }, signers: [] };
    const a = scopedClient({ txError: duplicate(), existing });
    m.createScopedClient.mockReturnValue(a.client);
    await createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY });
    const lookup = (a.client.selectFrom as ReturnType<typeof vi.fn>).mock.calls.find(
      (call) => call[0] === m.tables.submissions,
    )!;
    expect(JSON.stringify(lookup[2])).toContain('"u"');
    expect(m.createScopedClient).toHaveBeenCalledWith(1);
  });

  it('does not treat a duplicate with no key as a replay', async () => {
    m.createScopedClient.mockReturnValue(scopedClient({ txError: duplicate() }).client);
    await expect(createSubmission(1, 'u', { ...base, templateId: 3 })).rejects.toThrow('drizzle wrapped');
  });

  it('does not treat some other unique violation as a replay', async () => {
    m.createScopedClient.mockReturnValue(scopedClient({ txError: duplicate('esign_signers_external_id_unique') }).client);
    await expect(createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY })).rejects.toThrow('drizzle wrapped');
  });

  describe('findReplayedSubmission, asked by the route before it reads the PDF', () => {
    it('finds the request by the very id a send with this key would have made, for this creator', async () => {
      const made = scopedClient();
      m.createScopedClient.mockReturnValue(made.client);
      await createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY });

      const existing = { submission: { id: 9 }, signers: [{ id: 1 }] };
      const a = scopedClient({ existing });
      m.createScopedClient.mockReturnValue(a.client);
      await expect(findReplayedSubmission(1, 'u', KEY)).resolves.toEqual(existing);
      const lookup = (a.client.selectFrom as ReturnType<typeof vi.fn>).mock.calls.find(
        (call) => call[0] === m.tables.submissions,
      )!;
      expect(JSON.stringify(lookup[2])).toContain(externalIdOf(made));
      expect(JSON.stringify(lookup[2])).toContain('"u"');
    });

    it('is null when that person made nothing with that key', async () => {
      const a = scopedClient({ existing: { submission: undefined, signers: [] } });
      (a.client.selectFrom as ReturnType<typeof vi.fn>).mockImplementation(async () => []);
      m.createScopedClient.mockReturnValue(a.client);
      await expect(findReplayedSubmission(1, 'u', KEY)).resolves.toBeNull();
    });
  });

  it('says so in a plain 409, not the database error, when the earlier request has been removed', async () => {
    const a = scopedClient({ txError: duplicate(), existing: { submission: undefined, signers: [] } });
    (a.client.selectFrom as ReturnType<typeof vi.fn>).mockImplementation(async (table: unknown) =>
      table === m.tables.submissions ? [] : [TEMPLATE],
    );
    m.createScopedClient.mockReturnValue(a.client);
    const error = await createSubmission(1, 'u', { ...base, templateId: 3, requestKey: KEY }).catch((e) => e);
    expect(error).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(error.message).toBe(
      'This request was already created and has since been removed. Reload the page and send it again.',
    );
    expect(error.message).not.toMatch(/drizzle|constraint|violates/i);
  });
});

describe('templates', () => {
  const valid = {
    name: 'T',
    templateType: 'custom' as const,
    sourceDocumentPath: 'p',
    fieldsSchema: schemaFor(['owner', 'witness']),
  };

  it('refuses a layout whose roles repeat, on create and on update', async () => {
    m.createScopedClient.mockReturnValue(scopedClient().client);
    const dup = schemaFor(['owner', ' OWNER']);
    await expect(createTemplate(1, 'u', { ...valid, fieldsSchema: dup })).rejects.toThrow(
      /Two signers have the role/,
    );
    await expect(updateTemplate(1, 'u', 3, { fieldsSchema: dup })).rejects.toThrow(
      /Two signers have the role/,
    );
  });

  it('refuses to edit an archived template', async () => {
    m.createScopedClient.mockReturnValue(scopedClient({ template: { ...TEMPLATE, status: 'archived' } }).client);
    await expect(updateTemplate(1, 'u', 3, { name: 'New' })).rejects.toThrow(
      'This template is archived. Restore it before editing.',
    );
  });

  it('restores an archived template, and only restores it', async () => {
    const a = scopedClient({ template: { ...TEMPLATE, status: 'archived' } });
    m.createScopedClient.mockReturnValue(a.client);
    await updateTemplate(1, 'u', 3, { status: 'active' });
    expect(a.client.update).toHaveBeenCalledWith(
      m.tables.templates,
      expect.objectContaining({ status: 'active' }),
      expect.anything(),
    );
  });

  it('saves a replaced file, the type, and a description cleared to null', async () => {
    const a = scopedClient();
    m.createScopedClient.mockReturnValue(a.client);
    await updateTemplate(1, 'u', 3, {
      sourceDocumentPath: 'communities/1/esign-templates/new.pdf',
      templateType: 'proxy',
      description: null,
    });
    const data = (a.client.update as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Record<string, unknown>;
    expect(data).toMatchObject({
      sourceDocumentPath: 'communities/1/esign-templates/new.pdf',
      templateType: 'proxy',
      description: null,
    });
  });
});

describe('lists', () => {
  it('puts the newest request first', async () => {
    const c = scopedClient();
    (c.client.selectFrom as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, status: 'pending' },
      { id: 3, status: 'pending' },
      { id: 2, status: 'pending' },
    ]);
    m.createScopedClient.mockReturnValue(c.client);
    expect((await listSubmissions(1)).map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('puts active templates first, newest first, and archived ones at the end', async () => {
    const c = scopedClient();
    (c.client.selectFrom as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, status: 'active' },
      { id: 4, status: 'archived' },
      { id: 3, status: 'active' },
      { id: 2, status: 'archived' },
    ]);
    m.createScopedClient.mockReturnValue(c.client);
    expect((await listTemplates(1)).map((r) => r.id)).toEqual([3, 1, 4, 2]);
  });
});
