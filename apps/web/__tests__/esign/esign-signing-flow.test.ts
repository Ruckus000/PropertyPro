/**
 * The server-side signing flow: what getSignerContext records and refuses, what
 * submitSignature stores, and how a sign, a decline, a cancel and a finalize
 * behave when they meet. Services run for real; the database is a recording
 * stub, so each test reads the writes the code attempted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const table = (name: string, columns: string[]) =>
    Object.fromEntries(columns.map((column) => [column, `${name}.${column}`]));
  return {
    scoped: null as unknown as Record<string, ReturnType<typeof import('vitest')['vi']['fn']>>,
    unscopedRows: {} as Record<string, unknown[]>,
    /** What the signers query WITHOUT a limit returns: the earlier signers a sequential request checks. */
    priorSigners: [] as unknown[],
    underLock: {} as Record<string, unknown>,
    logAuditEvent: vi.fn(),
    canEmbedPng: vi.fn(async () => true),
    findUnsupportedCharacters: vi.fn(async () => [] as string[]),
    flattenSignedPdf: vi.fn(),
    uploadSignedDocument: vi.fn(),
    notify: {
      sendInvitations: vi.fn(async () => []),
      notifyDeclined: vi.fn(async () => undefined),
      notifyCanceled: vi.fn(async () => undefined),
      notifyCompleted: vi.fn(async () => undefined),
      notifyFinalizeFailed: vi.fn(async () => undefined),
      resolveRequestSender: vi.fn(async () => null),
    },
    tables: {
      esignSubmissions: table('submissions', ['id', 'status', 'updatedAt', 'expiresAt', 'communityId']),
      esignSigners: table('signers', ['id', 'status', 'submissionId', 'slug', 'sortOrder', 'deletedAt', 'communityId']),
      esignEvents: table('events', ['submissionId']),
      esignConsent: table('consent', ['userId', 'revokedAt']),
      esignTemplates: table('templates', ['id', 'deletedAt']),
      communities: table('communities', ['id']),
      users: table('users', ['id']),
    },
  };
});

vi.mock('@propertypro/db', () => ({
  ...h.tables,
  createScopedClient: vi.fn(() => h.scoped),
  logAuditEvent: h.logAuditEvent,
  createPresignedDownloadUrl: vi.fn(),
}));
vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: () => ({
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const name = Object.entries(h.tables).find(([, value]) => value === table)?.[0] ?? '';
          const rows = h.unscopedRows[name] ?? [];
          const awaited = name === 'esignSigners' ? h.priorSigners : rows;
          return Object.assign(Promise.resolve(awaited), { limit: () => Promise.resolve(rows) });
        },
      }),
    }),
  }),
}));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminTypedClient: vi.fn() }));
vi.mock('@propertypro/db/filters', () => ({
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
  and: (...parts: unknown[]) => ({ op: 'and', parts }),
  or: (...parts: unknown[]) => ({ op: 'or', parts }),
  lt: (column: unknown, value: unknown) => ({ op: 'lt', column, value }),
  isNull: (column: unknown) => ({ op: 'isNull', column }),
}));
vi.mock('@propertypro/email', () => ({}));
// Who is emailed is tested in esign-notifications.test.ts; here only that the flow asks for it.
vi.mock('../../src/lib/services/esign/notifications', () => h.notify);
vi.mock('../../src/lib/services/esign-pdf-service', () => ({
  flattenSignedPdf: h.flattenSignedPdf,
  computeDocumentHash: () => 'hash',
  uploadSignedDocument: h.uploadSignedDocument,
  canEmbedPng: h.canEmbedPng,
  findUnsupportedCharacters: h.findUnsupportedCharacters,
}));

import crypto from 'node:crypto';
import type { SubmitSignatureInput } from '../../src/lib/services/esign-service';
import {
  cancelSubmission,
  declineSigning,
  finalizeSubmission,
  getCancelReason,
  getSignerContext,
  submitSignature,
} from '../../src/lib/services/esign-service';
import { ESIGN_CONSENT_VERSION } from '@propertypro/shared';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const schema = {
  version: 1,
  signerRoles: ['signer', 'witness'],
  fields: [
    { id: 'sig', type: 'signature', signerRole: 'signer', page: 0, x: 10, y: 10, width: 20, height: 5, required: true, label: 'Owner signature' },
    { id: 'name', type: 'text', signerRole: 'signer', page: 0, x: 10, y: 20, width: 20, height: 5, required: false, label: 'Printed name' },
    { id: 'wsig', type: 'signature', signerRole: 'witness', page: 0, x: 10, y: 30, width: 20, height: 5, required: true },
  ],
};

function signerRow(over: Record<string, unknown> = {}) {
  return {
    id: 1, communityId: 7, submissionId: 10, externalId: 'sg-1', userId: null, email: 'a@test.com', name: 'Alice',
    role: 'signer', slug: 'slug-1', sortOrder: 0, status: 'opened', openedAt: null, completedAt: null,
    signedValues: null, deletedAt: null, ...over,
  };
}
function submissionRow(over: Record<string, unknown> = {}) {
  return {
    id: 10, communityId: 7, templateId: null, fieldsSchema: schema, sourceDocumentPath: 'doc.pdf', externalId: 'sub-ext',
    status: 'pending', signingOrder: 'parallel', expiresAt: null, messageSubject: 'Proxy form', messageBody: null,
    createdBy: 'user-1', deletedAt: null, ...over,
  };
}

/**
 * Queue update results in call order; anything past the queue matches one row.
 *
 * The transaction hands its callback `tx`, an object of its own with its own
 * recorders, drawing on the same queues. So a write made through `tx` and one
 * made through the scoped client are told apart: a write meant to commit with
 * its siblings that went through the scoped client lands in `update`/`insert`
 * and fails the test that expects it in `tx`.
 */
interface ClientStub {
  update: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  selectFrom: ReturnType<typeof vi.fn>;
  logAudit: ReturnType<typeof vi.fn>;
}
interface ScopedStub extends ClientStub {
  transaction: ReturnType<typeof vi.fn>;
  tx: ClientStub;
}

function scopedStub(updates: unknown[][] = [], selects: unknown[][] = []): ScopedStub {
  const updateQueue = [...updates];
  const selectQueue = [...selects];
  const client = (): ClientStub => ({
    update: vi.fn(async () => updateQueue.shift() ?? [{ id: 1 }]),
    insert: vi.fn(async () => [{ id: 1 }]),
    selectFrom: vi.fn(async (table?: unknown, _columns?: unknown, where?: unknown) =>
      // The signer's own row, read again under the request's lock. `underLock`
      // is what it has become since the page read it.
      table === h.tables.esignSigners && (where as { column?: unknown })?.column === 'signers.id'
        ? [{ ...(h.unscopedRows.esignSigners?.[0] as object), ...h.underLock }]
        : (selectQueue.shift() ?? []),
    ),
    logAudit: vi.fn(async (params: Record<string, unknown>) => h.logAuditEvent({ ...params, communityId: 7 })),
  });
  const tx = client();
  const self: ScopedStub = {
    ...client(),
    tx,
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
  };
  h.scoped = self as never;
  return self;
}

function givenRows(rows: { signer?: unknown; submission?: unknown; community?: unknown; prior?: unknown[] } = {}) {
  h.underLock = {};
  h.priorSigners = rows.prior ?? [];
  h.unscopedRows = {
    esignSigners: [rows.signer ?? signerRow()],
    esignSubmissions: [rows.submission ?? submissionRow()],
    esignTemplates: [],
    communities: [rows.community ?? { name: 'Sunset Condos', timezone: 'America/New_York', deletedAt: null }],
  };
}

const signInput = (values: SubmitSignatureInput['signedValues'] = {}): SubmitSignatureInput => ({
  signedValues: {
    k1: { fieldId: 'sig', type: 'signature', value: PNG, signedAt: '2026-11-30T12:00:00.000Z' },
    ...values,
  },
  consentGiven: true,
  consentVersion: ESIGN_CONSENT_VERSION,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.canEmbedPng.mockResolvedValue(true);
  h.findUnsupportedCharacters.mockResolvedValue([]);
  scopedStub();
  givenRows();
});

describe('getSignerContext', () => {
  it('returns the community and the document name', async () => {
    givenRows({ submission: submissionRow({ messageSubject: null }) });
    const context = await getSignerContext('slug-1', 'sub-ext');
    expect(context.community).toEqual({ name: 'Sunset Condos', timeZone: 'America/New_York' });
    expect(context.documentName).toBe('Document for signature');
  });

  it('records the open once, with the IP and user agent, only for the call that changed the row', async () => {
    givenRows({ signer: signerRow({ status: 'pending' }) });
    const first = scopedStub([[{ id: 1 }]]);
    await getSignerContext('slug-1', 'sub-ext', { markOpened: { ipAddress: '203.0.113.5', userAgent: 'UA/1' } });
    expect(first.tx.insert).toHaveBeenCalledTimes(1);
    expect(first.insert).not.toHaveBeenCalled();
    expect(first.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'opened', ipAddress: '203.0.113.5', userAgent: 'UA/1' }),
    );

    // A second page load: the conditional update matches nothing, so no event.
    const second = scopedStub([[]]);
    await getSignerContext('slug-1', 'sub-ext', { markOpened: { ipAddress: '203.0.113.5', userAgent: 'UA/1' } });
    expect(second.tx.update).toHaveBeenCalledTimes(1);
    expect(second.tx.insert).not.toHaveBeenCalled();
    expect(second.update).not.toHaveBeenCalled();
  });

  it('does not record an open for a submit or decline lookup', async () => {
    givenRows({ signer: signerRow({ status: 'pending' }) });
    const scoped = scopedStub();
    await getSignerContext('slug-1', 'sub-ext');
    expect(scoped.update).not.toHaveBeenCalled();
    expect(scoped.tx.update).not.toHaveBeenCalled();
  });

  it('refuses a soft-deleted community with a plain sentence', async () => {
    givenRows({ community: { name: 'Gone HOA', timezone: 'UTC', deletedAt: new Date() } });
    await expect(getSignerContext('slug-1', 'sub-ext')).rejects.toThrow(
      'This association is no longer active, so this document cannot be signed.',
    );
  });

  it('says what the caller asked it to say, not the signing sentence, when the association is gone', async () => {
    givenRows({ community: { name: 'Gone HOA', timezone: 'UTC', deletedAt: new Date() } });
    await expect(
      getSignerContext('slug-1', 'sub-ext', { inactiveMessage: 'The copy is not available from this link.' }),
    ).rejects.toThrow('The copy is not available from this link.');
  });

  it('keeps at most 300 characters of the user agent when it records the open', async () => {
    givenRows({ signer: signerRow({ status: 'pending' }) });
    const scoped = scopedStub([[{ id: 1 }]]);
    await getSignerContext('slug-1', 'sub-ext', { markOpened: { ipAddress: '203.0.113.5', userAgent: 'u'.repeat(8000) } });
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'opened', userAgent: 'u'.repeat(300) }),
    );
  });

  describe('counting who has not signed, which only one case needs', () => {
    const pastExpiry = () => new Date(Date.now() - 86_400_000);

    it('counts the unsigned for a signer who signed on a request still stored as pending past its expiry', async () => {
      givenRows({
        signer: signerRow({ status: 'completed' }),
        submission: submissionRow({ expiresAt: pastExpiry() }),
        prior: [{ status: 'completed' }, { status: 'completed' }],
      });
      expect((await getSignerContext('slug-1', 'sub-ext')).unsignedCount).toBe(0);
      givenRows({
        signer: signerRow({ status: 'completed' }),
        submission: submissionRow({ expiresAt: pastExpiry() }),
        prior: [{ status: 'completed' }, { status: 'opened' }, { status: 'pending' }],
      });
      expect((await getSignerContext('slug-1', 'sub-ext')).unsignedCount).toBe(2);
    });

    it.each([
      ['a signer who has not signed', signerRow({ status: 'opened' }), submissionRow({ expiresAt: pastExpiry() })],
      ['a request that has not expired', signerRow({ status: 'completed' }), submissionRow()],
      ['a request that was closed rather than left to expire', signerRow({ status: 'completed' }), submissionRow({ status: 'cancelled', expiresAt: pastExpiry() })],
    ])('reads nothing for %s', async (_name, signer, submission) => {
      givenRows({ signer, submission, prior: [{ status: 'opened' }] });
      expect((await getSignerContext('slug-1', 'sub-ext')).unsignedCount).toBeUndefined();
    });
  });

  it('is not "waiting" in a declined sequential request', async () => {
    givenRows({
      signer: signerRow({ id: 2, role: 'witness', sortOrder: 1 }),
      submission: submissionRow({ status: 'declined', signingOrder: 'sequential' }),
    });
    const context = await getSignerContext('slug-1', 'sub-ext');
    expect(context.isWaiting).toBe(false);
  });
});

describe('who may act (signature, decline)', () => {
  it.each([
    ['declined', 'Another signer declined this request'],
    ['processing', 'the document is being finished'],
    ['processing_failed', 'The signed copy is still being prepared'],
    ['completed', 'already been fully signed'],
    ['cancelled', 'has been canceled'],
  ])('refuses both once the request is %s, with its own sentence', async (status, sentence) => {
    givenRows({ submission: submissionRow({ status, signingOrder: 'sequential' }) });
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toThrow(sentence);
    await expect(declineSigning('slug-1', undefined, 'sub-ext')).rejects.toThrow(sentence);
    expect(h.scoped.transaction).not.toHaveBeenCalled();
  });

  it('refuses an expired request', async () => {
    givenRows({ submission: submissionRow({ expiresAt: new Date('2020-01-01') }) });
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toThrow('has expired');
  });

  it('answers a signer who already signed with ESIGN_ALREADY_SIGNED', async () => {
    givenRows({ signer: signerRow({ status: 'completed' }) });
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toMatchObject({
      statusCode: 422,
      code: 'ESIGN_ALREADY_SIGNED',
    });
  });
});

describe('submitSignature', () => {
  it('refuses an image pdf-lib cannot embed before anything is stored', async () => {
    h.canEmbedPng.mockResolvedValue(false);
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toThrow(
      '"Owner signature" could not be read as an image',
    );
    expect(h.scoped.transaction).not.toHaveBeenCalled();
  });

  it('refuses text the font cannot draw, naming the characters, before anything is stored', async () => {
    h.findUnsupportedCharacters.mockResolvedValue(['🥳', '漢']);
    await expect(
      submitSignature(
        'slug-1',
        signInput({ k2: { fieldId: 'name', type: 'text' as const, value: 'Pat 🥳 漢', signedAt: '2026-11-30T12:00:00.000Z' } }),
        '1.1.1.1',
        'UA',
        'sub-ext',
      ),
    ).rejects.toThrow('"Printed name" has characters that cannot be printed on the document: 🥳 漢');
    expect(h.scoped.transaction).not.toHaveBeenCalled();
  });

  it('stores only what was filled: an empty optional text is dropped', async () => {
    const scoped = scopedStub();
    await submitSignature(
      'slug-1',
      signInput({ k2: { fieldId: 'name', type: 'text', value: '   ', signedAt: '2026-11-30T12:00:00.000Z' } }),
      '1.1.1.1',
      'UA',
      'sub-ext',
    );
    const signerUpdate = scoped.tx.update.mock.calls.find((call) => call[0] === h.tables.esignSigners)!;
    expect(Object.keys((signerUpdate[1] as { signedValues: object }).signedValues)).toEqual(['sig']);
  });

  it('stamps a date field with the signing day in the community time zone, whatever the client sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T03:30:00.000Z')); // still Nov 30 in Los Angeles
    try {
      givenRows({
        submission: submissionRow({
          fieldsSchema: {
            ...schema,
            fields: [
              ...schema.fields,
              { id: 'dated', type: 'date', signerRole: 'signer', page: 0, x: 10, y: 40, width: 20, height: 5, required: true },
            ],
          },
        }),
        community: { name: 'Pacific HOA', timezone: 'America/Los_Angeles', deletedAt: null },
      });
      const scoped = scopedStub();
      await submitSignature(
        'slug-1',
        signInput({ k9: { fieldId: 'dated', type: 'date', value: 'Jan 1, 1999', signedAt: '1999-01-01T00:00:00.000Z' } }),
        '1.1.1.1',
        'UA',
        'sub-ext',
      );
      const signerUpdate = scoped.tx.update.mock.calls.find((call) => call[0] === h.tables.esignSigners)!;
      expect((signerUpdate[1] as { signedValues: Record<string, { value: string }> }).signedValues.dated!.value).toBe('November 30, 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the signer, the event and the consent in one transaction, holding the submission lock first', async () => {
    const scoped = scopedStub();
    await submitSignature('slug-1', signInput(), '203.0.113.5', 'UA/2', 'sub-ext');
    expect(scoped.transaction).toHaveBeenCalledTimes(1);
    // The first write is the conditional touch of the submission row.
    expect(scoped.tx.update.mock.calls[0]![0]).toBe(h.tables.esignSubmissions);
    expect(scoped.tx.update.mock.calls[0]![2]).toMatchObject({
      op: 'and',
      parts: [expect.anything(), { op: 'eq', column: 'submissions.status', value: 'pending' }],
    });
    const events = scoped.tx.insert.mock.calls.filter((call) => call[0] === h.tables.esignEvents).map((call) => call[1]);
    expect(events).toEqual([
      expect.objectContaining({ eventType: 'signer_completed', ipAddress: '203.0.113.5', userAgent: 'UA/2' }),
      expect.objectContaining({ eventType: 'consent_given' }),
    ]);
    // None of it went round the transaction.
    expect(scoped.insert).not.toHaveBeenCalled();
    expect(scoped.update.mock.calls.filter((call) => call[0] === h.tables.esignSigners)).toEqual([]);
  });

  it('loses cleanly to a decline or cancel that got there first: 422 and nothing else written', async () => {
    const scoped = scopedStub([[]], [[{ id: 10, status: 'declined' }]]);
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toThrow(
      'Another signer declined this request',
    );
    expect(scoped.tx.update).toHaveBeenCalledTimes(1);
    expect(scoped.tx.insert).not.toHaveBeenCalled();
    expect(scoped.insert).not.toHaveBeenCalled();
  });

  it('refuses a double submit: the second finds the signer already completed', async () => {
    scopedStub([[{ id: 10 }], []]);
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toMatchObject({
      code: 'ESIGN_ALREADY_SIGNED',
    });
  });

  it('tells the last signer their signature is saved when finalizing fails', async () => {
    h.flattenSignedPdf.mockRejectedValueOnce(new Error('boom'));
    scopedStub(
      [[{ id: 10 }], [{ id: 1 }], [{ id: 10, templateId: null, fieldsSchema: schema, sourceDocumentPath: 'doc.pdf' }]],
      // First the signers as the transaction sees them, then the completion check's own read.
      [
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
      ],
    );
    const result = await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(result.success).toBe(true);
    expect(result.submissionStatus).toBe('processing_failed');
    expect(result.message).toContain('Your signature is saved');
  });
});

describe('submitSignature: a finalization check that throws', () => {
  const rowOf = (id: number, sortOrder: number, status: string) =>
    signerRow({ id, sortOrder, status, slug: `slug-${id}`, email: `s${id}@test.com`, name: `Signer ${id}` });

  /** The completion check's own read of the signers fails; the transaction's read is untouched. */
  function checkThrows(rows: unknown[]) {
    const scoped = scopedStub([[{ id: 10 }], [{ id: 1 }]], [rows]);
    scoped.selectFrom.mockRejectedValueOnce(new Error('db blip'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    return scoped;
  }

  it('leaves the request pending, and tells the sender nothing, while signers are still to come', async () => {
    checkThrows([rowOf(1, 0, 'completed'), rowOf(2, 0, 'pending'), rowOf(3, 0, 'pending')]);
    const result = await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(result).toMatchObject({ success: true, signerStatus: 'completed', submissionStatus: 'pending' });
    expect(result.message).toBeUndefined();
    expect(h.notify.notifyFinalizeFailed).not.toHaveBeenCalled();
  });

  it('reports a failed signed copy, and tells the sender once, when everyone had signed', async () => {
    checkThrows([rowOf(1, 0, 'completed'), rowOf(2, 0, 'completed')]);
    const result = await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(result.submissionStatus).toBe('processing_failed');
    expect(result.message).toContain('Your signature is saved');
    expect(h.notify.notifyFinalizeFailed).toHaveBeenCalledTimes(1);
  });
});

describe('what a signer\'s browser sends is kept short', () => {
  const LONG = 'u'.repeat(8000);

  it('on a signature: the event and the consent record carry at most 300 characters', async () => {
    givenRows({ signer: signerRow({ userId: 'user-5' }) });
    const scoped = scopedStub();
    await submitSignature('slug-1', signInput(), '1.1.1.1', LONG, 'sub-ext');
    const written = scoped.tx.insert.mock.calls.map((call) => (call[1] as { userAgent?: string }).userAgent);
    expect(written).toHaveLength(3);
    expect(written.every((agent) => agent === 'u'.repeat(300))).toBe(true);
  });

  it('on a decline', async () => {
    const scoped = scopedStub();
    await declineSigning('slug-1', 'No', 'sub-ext', { ipAddress: '1.1.1.1', userAgent: LONG });
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'declined', userAgent: 'u'.repeat(300) }),
    );
  });
});

describe('declineSigning', () => {
  it('stores and emails the reason without control or invisible characters, so a NUL cannot fail the decline', async () => {
    const scoped = scopedStub();
    await declineSigning('slug-1', 'a\u0000b\u200B c\n\n d', 'sub-ext', { ipAddress: '1.1.1.1', userAgent: 'UA' });
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'declined', eventData: { reason: 'ab c d' } }),
    );
    expect(h.notify.notifyDeclined).toHaveBeenCalledWith(expect.objectContaining({ reason: 'ab c d' }));
  });

  it('stores no reason, rather than invisible ones, when nothing visible is left', async () => {
    const scoped = scopedStub();
    await declineSigning('slug-1', '\u200B \u0000', 'sub-ext', { ipAddress: '1.1.1.1', userAgent: 'UA' });
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'declined', eventData: { reason: null } }),
    );
    expect(h.notify.notifyDeclined).toHaveBeenCalledWith(expect.objectContaining({ reason: null }));
  });

  it('closes the submission and the signer conditionally, in one transaction, with the IP and user agent', async () => {
    const scoped = scopedStub();
    await declineSigning('slug-1', 'No thanks', 'sub-ext', { ipAddress: '203.0.113.9', userAgent: 'UA/3' });
    expect(scoped.transaction).toHaveBeenCalledTimes(1);
    const [submissionUpdate, signerUpdate] = scoped.tx.update.mock.calls;
    expect(submissionUpdate![0]).toBe(h.tables.esignSubmissions);
    expect(submissionUpdate![2]).toMatchObject({ parts: [expect.anything(), { column: 'submissions.status', value: 'pending' }] });
    expect(signerUpdate![0]).toBe(h.tables.esignSigners);
    expect(scoped.update).not.toHaveBeenCalled();
    expect(scoped.insert).not.toHaveBeenCalled();
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'declined', ipAddress: '203.0.113.9', userAgent: 'UA/3', eventData: { reason: 'No thanks' } }),
    );
  });

  it('loses to a signature that completed the request first: 422 and no event', async () => {
    const scoped = scopedStub([[]], [[{ status: 'processing' }]]);
    await expect(declineSigning('slug-1', undefined, 'sub-ext')).rejects.toThrow('being finished');
    expect(scoped.tx.insert).not.toHaveBeenCalled();
  });
});

describe('cancelSubmission', () => {
  function stubForCancel(updateResult: unknown[]) {
    return scopedStub(
      [updateResult],
      [[{ id: 10, communityId: 7, status: 'pending', templateId: null }], [], []],
    );
  }

  it('cancels only while still pending, in a transaction with its event', async () => {
    const scoped = stubForCancel([{ id: 10 }]);
    await cancelSubmission(7, 'user-1', 10);
    expect(scoped.transaction).toHaveBeenCalled();
    const where = JSON.stringify(scoped.tx.update.mock.calls[0]![2]);
    expect(where).toContain('"value":"pending"');
    expect(scoped.tx.insert).toHaveBeenCalledWith(h.tables.esignEvents, expect.objectContaining({ eventType: 'cancelled' }));
    // The audit row commits with the cancel, through the same transaction.
    expect(scoped.tx.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', action: 'esign_submission_cancelled', resourceId: '10' }),
    );
    expect(scoped.logAudit).not.toHaveBeenCalled();
    expect(h.logAuditEvent).toHaveBeenCalledTimes(1);
    expect(scoped.update).not.toHaveBeenCalled();
    expect(scoped.insert).not.toHaveBeenCalled();
  });

  it('loses to a signer who finished first: 422 and no event', async () => {
    const scoped = stubForCancel([]);
    await expect(cancelSubmission(7, 'user-1', 10)).rejects.toThrow('can be canceled');
    expect(scoped.tx.insert).not.toHaveBeenCalled();
    expect(scoped.tx.logAudit).not.toHaveBeenCalled();
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });
});

describe('cancelSubmission: a request that can never finish on its own', () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  function stubFor(status: string, updatedAt: Date, updateResult: unknown[] = [{ id: 10 }]) {
    return scopedStub([updateResult], [[{ id: 10, communityId: 7, status, updatedAt, templateId: null }], [], []]);
  }

  it('cancels a request whose signed copy could not be made, so it has an exit', async () => {
    const scoped = stubFor('processing_failed', minutesAgo(1));
    await cancelSubmission(7, 'user-1', 10);
    const where = JSON.stringify(scoped.tx.update.mock.calls[0]![2]);
    expect(where).toContain('"value":"processing_failed"');
    expect(scoped.tx.insert).toHaveBeenCalledWith(h.tables.esignEvents, expect.objectContaining({ eventType: 'cancelled' }));
  });

  it('cancels one stuck in processing for over two minutes, and only on that condition', async () => {
    const scoped = stubFor('processing', minutesAgo(3));
    await cancelSubmission(7, 'user-1', 10);
    const where = JSON.stringify(scoped.tx.update.mock.calls[0]![2]);
    expect(where).toContain('"value":"processing"');
    expect(where).toContain('"op":"lt"');
    expect(scoped.tx.insert).toHaveBeenCalledWith(h.tables.esignEvents, expect.objectContaining({ eventType: 'cancelled' }));
  });

  it('refuses a request that is being finalized right now', async () => {
    const scoped = stubFor('processing', minutesAgo(1));
    await expect(cancelSubmission(7, 'user-1', 10)).rejects.toMatchObject({ statusCode: 422 });
    expect(scoped.transaction).not.toHaveBeenCalled();
  });

  it.each(['completed', 'declined', 'cancelled'])('refuses a %s request', async (status) => {
    const scoped = stubFor(status, minutesAgo(10));
    await expect(cancelSubmission(7, 'user-1', 10)).rejects.toMatchObject({ statusCode: 422 });
    expect(scoped.transaction).not.toHaveBeenCalled();
  });

  it('loses to a finalization that completed between the read and the write', async () => {
    const scoped = stubFor('processing_failed', minutesAgo(5), []);
    await expect(cancelSubmission(7, 'user-1', 10)).rejects.toMatchObject({ statusCode: 422 });
    expect(scoped.tx.insert).not.toHaveBeenCalled();
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });
});

describe('finalizeSubmission', () => {
  const actor = { userId: 'manager-1', requestId: 'req-1' };
  const signedValues = { sig: { fieldId: 'sig', type: 'signature', value: PNG, signedAt: 'x' } };
  const subRow = submissionRow({ status: 'processing' });

  it('claims a failed request and runs completion, writing the result only while it holds the claim', async () => {
    h.flattenSignedPdf.mockResolvedValue(new Uint8Array([1]));
    h.uploadSignedDocument.mockResolvedValue('communities/7/esign-signed/10/doc_signed_abcd1234.pdf');
    const scoped = scopedStub(
      [[{ ...subRow }], [{ id: 10 }]],
      [[subRow], [{ id: 1, role: 'signer', status: 'completed', signedValues }]],
    );
    const result = await finalizeSubmission(7, 10, actor);
    expect(result.status).toBe('completed');
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'esign_submission_finalize_retried', userId: 'manager-1' }),
    );
    const finalWrite = scoped.tx.update.mock.calls[0]!;
    expect(finalWrite[1]).toMatchObject({ status: 'completed' });
    expect(finalWrite[2]).toMatchObject({
      parts: [expect.anything(), { column: 'submissions.status', value: 'processing' }],
    });
  });

  it('claims from processing_failed, from a processing claim older than two minutes, and from pending only when every signer signed', async () => {
    const scoped = scopedStub(
      [[{ ...subRow }], [{ id: 10 }]],
      [[subRow], [{ id: 1, role: 'signer', status: 'completed', signedValues }]],
    );
    h.flattenSignedPdf.mockResolvedValue(new Uint8Array([1]));
    h.uploadSignedDocument.mockResolvedValue('p');
    await finalizeSubmission(7, 10, actor);
    const where = scoped.update.mock.calls[0]![2] as { parts: Array<{ op: string; parts?: unknown[] }> };
    const alternatives = JSON.stringify(where.parts[1]);
    expect(alternatives).toContain('"value":"processing_failed"');
    expect(alternatives).toContain('"op":"lt"');
    expect(alternatives).toContain('"value":"pending"');
  });

  it('does not offer the pending claim while a signer is still to sign', async () => {
    const scoped = scopedStub([[]], [[subRow], [{ id: 1, role: 'signer', status: 'opened' }], [{ status: 'pending' }]]);
    await expect(finalizeSubmission(7, 10, actor)).rejects.toThrow('until every signer has signed');
    expect(JSON.stringify(scoped.update.mock.calls[0]![2])).not.toContain('"value":"pending"');
  });

  it.each([
    ['completed', 'already complete'],
    ['processing', 'being finalized right now'],
    ['cancelled', 'closed'],
  ])('tells the loser why when the request is %s', async (status, sentence) => {
    scopedStub([[]], [[subRow], [{ id: 1, status: 'completed' }], [{ status }]]);
    await expect(finalizeSubmission(7, 10, actor)).rejects.toMatchObject({ statusCode: 422, message: expect.stringContaining(sentence) });
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });

  it('is a 404 for a request that does not exist in this community', async () => {
    scopedStub([], [[]]);
    await expect(finalizeSubmission(7, 999, actor)).rejects.toThrow('Signing request not found');
  });

  it('does not overwrite the winner when its claim was lost mid-flight', async () => {
    h.flattenSignedPdf.mockResolvedValue(new Uint8Array([1]));
    h.uploadSignedDocument.mockResolvedValue('p');
    const scoped = scopedStub(
      [[{ ...subRow }], []], // the final conditional write matches nothing
      // The request, its signers, the certificate's community and history, then the status re-read.
      [[subRow], [{ id: 1, role: 'signer', status: 'completed', signedValues }], [], [], [{ status: 'completed' }]],
    );
    const result = await finalizeSubmission(7, 10, actor);
    expect(result.status).toBe('completed');
    expect(scoped.tx.insert).not.toHaveBeenCalledWith(h.tables.esignEvents, expect.objectContaining({ eventType: 'submission_completed' }));
  });
});


// ---------------------------------------------------------------------------
// Who is told. What the emails say is esign-notifications.test.ts; here, that
// each step asks for the right notice, from the right place, once.
// ---------------------------------------------------------------------------

describe('who the flow tells', () => {
  const row = (id: number, sortOrder: number, status: string, extra: Record<string, unknown> = {}) =>
    signerRow({ id, sortOrder, status, slug: `slug-${id}`, email: `s${id}@test.com`, name: `Signer ${id}`, ...extra });

  /** Everyone's rows as the signature transaction reads them back, with signer 1 already completed. */
  function afterSigning(rows: unknown[]) {
    return scopedStub([[{ id: 10 }], [{ id: 1 }]], [rows]);
  }

  it('invites the signer whose turn this signature opened, after the commit, and nobody further back', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: true }) });
    afterSigning([row(1, 0, 'completed'), row(2, 1, 'pending'), row(3, 2, 'pending')]);
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.sendInvitations).toHaveBeenCalledTimes(1);
    expect(h.notify.sendInvitations).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 7, inviteIds: [2], kind: 'turn' }),
    );
  });

  it('does not invite anyone behind a signer who shares the position of one still to sign', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: true }) });
    afterSigning([row(1, 0, 'completed'), row(2, 0, 'pending'), row(3, 1, 'pending')]);
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.sendInvitations).not.toHaveBeenCalled();
  });

  it('invites every signer a position opens at once', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: true }) });
    afterSigning([row(1, 0, 'completed'), row(2, 1, 'pending'), row(3, 1, 'opened'), row(4, 2, 'pending')]);
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.sendInvitations).toHaveBeenCalledWith(expect.objectContaining({ inviteIds: [2, 3] }));
  });

  it('invites no one when the links are shared by hand', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: false }) });
    afterSigning([row(1, 0, 'completed'), row(2, 1, 'pending')]);
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.sendInvitations).not.toHaveBeenCalled();
  });

  it('invites no one in a parallel request', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'parallel', sendEmail: true }) });
    afterSigning([row(1, 0, 'completed'), row(2, 1, 'pending')]);
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.sendInvitations).not.toHaveBeenCalled();
  });

  it('tells nobody when the signature itself is refused', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: true }) });
    scopedStub([[]], [[{ id: 10, status: 'declined' }]]);
    await expect(submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext')).rejects.toThrow();
    expect(h.notify.sendInvitations).not.toHaveBeenCalled();
    expect(h.notify.notifyFinalizeFailed).not.toHaveBeenCalled();
  });

  it('tells the sender when the last signature could not be finalized', async () => {
    h.flattenSignedPdf.mockRejectedValueOnce(new Error('boom'));
    scopedStub(
      [[{ id: 10 }], [{ id: 1 }], [{ id: 10, templateId: null, fieldsSchema: schema, sourceDocumentPath: 'doc.pdf' }]],
      [
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
      ],
    );
    await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(h.notify.notifyFinalizeFailed).toHaveBeenCalledTimes(1);
    expect(h.notify.notifyFinalizeFailed).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 7, submission: expect.objectContaining({ id: 10 }) }),
    );
  });

  it('does not tell the sender about a failure from a finalization that was not this signature', async () => {
    // The request is already failed: this signer's check finds it so and claims nothing.
    scopedStub(
      [[{ id: 10 }], [{ id: 1 }], []],
      [
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
        [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }],
        [{ status: 'processing_failed' }],
      ],
    );
    const result = await submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext');
    expect(result.submissionStatus).toBe('processing_failed');
    expect(h.notify.notifyFinalizeFailed).not.toHaveBeenCalled();
  });

  it('sends the completion notice only from the attempt that wrote the result', async () => {
    const subRowProcessing = submissionRow({ status: 'processing' });
    const signedValues = { sig: { fieldId: 'sig', type: 'signature', value: PNG, signedAt: 'x' } };
    h.flattenSignedPdf.mockResolvedValue(new Uint8Array([1]));
    h.uploadSignedDocument.mockResolvedValue('p');
    const won = scopedStub(
      [[{ ...subRowProcessing }], [{ ...subRowProcessing, status: 'completed' }]],
      [[subRowProcessing], [{ id: 1, role: 'signer', status: 'completed', signedValues }]],
    );
    await finalizeSubmission(7, 10, { userId: 'manager-1' });
    expect(won.tx.update).toHaveBeenCalled();
    expect(h.notify.notifyCompleted).toHaveBeenCalledTimes(1);

    h.notify.notifyCompleted.mockClear();
    scopedStub(
      [[{ ...subRowProcessing }], []], // the claim was lost before the result was written
      [[subRowProcessing], [{ id: 1, role: 'signer', status: 'completed', signedValues }], [{ status: 'completed' }]],
    );
    await finalizeSubmission(7, 10, { userId: 'manager-1' });
    expect(h.notify.notifyCompleted).not.toHaveBeenCalled();
  });

  it('does not tell the sender when the manager retry fails: they are looking at the result', async () => {
    const subRowProcessing = submissionRow({ status: 'processing' });
    h.flattenSignedPdf.mockRejectedValueOnce(new Error('boom'));
    scopedStub(
      [[{ ...subRowProcessing }], [{ id: 10 }]],
      [[subRowProcessing], [{ id: 1, role: 'signer', status: 'completed', signedValues: {} }]],
    );
    const result = await finalizeSubmission(7, 10, { userId: 'manager-1' });
    expect(result.status).toBe('processing_failed');
    expect(h.notify.notifyFinalizeFailed).not.toHaveBeenCalled();
  });

  it('on a decline, hands over the signers as they stood before it, with the reason', async () => {
    givenRows({ submission: submissionRow({ signingOrder: 'sequential', sendEmail: true }) });
    const before = [row(1, 0, 'opened'), row(2, 1, 'pending')];
    scopedStub([[{ id: 10 }], [{ id: 1 }]], [before]);
    await declineSigning('slug-1', 'No thanks', 'sub-ext', { ipAddress: '1.1.1.1', userAgent: 'UA' });
    expect(h.notify.notifyDeclined).toHaveBeenCalledTimes(1);
    expect(h.notify.notifyDeclined).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 7, signers: before, declinerId: 1, reason: 'No thanks' }),
    );
  });

  it('on a refused decline, tells nobody', async () => {
    scopedStub([[]], [[{ status: 'processing' }]]);
    await expect(declineSigning('slug-1', 'x', 'sub-ext')).rejects.toThrow();
    expect(h.notify.notifyDeclined).not.toHaveBeenCalled();
  });

  it('on a cancel, hands over the signers read in the same transaction', async () => {
    const signers = [row(1, 0, 'completed'), row(2, 1, 'pending')];
    const scoped = scopedStub(
      [[{ id: 10 }]],
      [[{ id: 10, communityId: 7, status: 'pending', templateId: null, signingOrder: 'sequential' }], [], [], signers],
    );
    await cancelSubmission(7, 'user-1', 10);
    expect(scoped.tx.selectFrom).toHaveBeenCalledWith(h.tables.esignSigners, {}, expect.anything());
    expect(h.notify.notifyCanceled).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 7, signers, submission: expect.objectContaining({ id: 10 }) }),
    );
  });

  it('on a refused cancel, tells nobody', async () => {
    scopedStub([[]], [[{ id: 10, communityId: 7, status: 'pending', templateId: null }], [], []]);
    await expect(cancelSubmission(7, 'user-1', 10)).rejects.toThrow('can be canceled');
    expect(h.notify.notifyCanceled).not.toHaveBeenCalled();
  });
});

describe('the emailed code', () => {
  const token = 'the-browser-token';
  const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
  const verified = { accessTokenHash: hash(token), accessExpiresAt: new Date(Date.now() + 60_000) };
  const coded = submissionRow({ requireCode: true });
  const submit = (accessToken?: string | null) =>
    submitSignature('slug-1', signInput(), '1.1.1.1', 'UA', 'sub-ext', accessToken);

  it('is locked without the token, with a wrong one, and once the token has expired; open with it', async () => {
    givenRows({ submission: coded, signer: signerRow(verified) });
    expect((await getSignerContext('slug-1', 'sub-ext')).locked).toBe(true);
    expect((await getSignerContext('slug-1', 'sub-ext', { accessToken: 'x' })).locked).toBe(true);
    expect((await getSignerContext('slug-1', 'sub-ext', { accessToken: token })).locked).toBe(false);
    givenRows({ submission: coded, signer: signerRow({ ...verified, accessExpiresAt: new Date(Date.now() - 1) }) });
    expect((await getSignerContext('slug-1', 'sub-ext', { accessToken: token })).locked).toBe(true);
  });

  it('is never locked when the request asks no code or the person was let through', async () => {
    expect((await getSignerContext('slug-1', 'sub-ext')).locked).toBe(false);
    givenRows({ submission: coded, signer: signerRow({ codeWaivedAt: new Date() }) });
    expect((await getSignerContext('slug-1', 'sub-ext')).locked).toBe(false);
  });

  it('does not record an open from someone who has not entered the code', async () => {
    givenRows({ submission: coded, signer: signerRow({ status: 'pending' }) });
    const scoped = scopedStub([[{ id: 1 }]]);
    await getSignerContext('slug-1', 'sub-ext', { markOpened: { ipAddress: '1.1.1.1', userAgent: 'UA' } });
    expect(scoped.tx.update).not.toHaveBeenCalled();
  });

  it('refuses to sign or decline while locked, before anything is written', async () => {
    givenRows({ submission: coded, signer: signerRow(verified) });
    const scoped = scopedStub();
    await expect(submit()).rejects.toMatchObject({ statusCode: 403, code: 'ESIGN_CODE_REQUIRED' });
    await expect(declineSigning('slug-1', 'no', 'sub-ext')).rejects.toMatchObject({ code: 'ESIGN_CODE_REQUIRED' });
    expect(scoped.transaction).not.toHaveBeenCalled();
  });

  it('refuses when the code was turned on between the page read and the lock', async () => {
    givenRows({ signer: signerRow() }); // read: no code asked for
    const scoped = scopedStub([[coded]]); // locked: it is
    await expect(submit()).rejects.toMatchObject({ code: 'ESIGN_CODE_REQUIRED' });
    expect(scoped.tx.update).toHaveBeenCalledTimes(1);
    expect(scoped.tx.insert).not.toHaveBeenCalled();
    const declining = scopedStub([[coded]]);
    await expect(declineSigning('slug-1', 'no', 'sub-ext')).rejects.toMatchObject({ code: 'ESIGN_CODE_REQUIRED' });
    expect(declining.tx.insert).not.toHaveBeenCalled();
  });

  it('refuses a link the sender replaced between the page read and the lock', async () => {
    givenRows();
    h.underLock = { slug: 'slug-2' };
    const scoped = scopedStub();
    await expect(submit()).rejects.toThrow('This signing link does not work');
    expect(scoped.tx.insert).not.toHaveBeenCalled();
    await expect(declineSigning('slug-1', 'no', 'sub-ext')).rejects.toThrow('This signing link does not work');
  });

  it('records an open only against the link that was opened: a corrected signer has opened nothing', async () => {
    givenRows({ signer: signerRow({ status: 'pending' }) });
    const scoped = scopedStub([[{ id: 1 }]]);
    await getSignerContext('slug-1', 'sub-ext', { markOpened: { ipAddress: '1.1.1.1', userAgent: 'UA' } });
    expect(scoped.tx.update.mock.calls[0]![2]).toMatchObject({
      op: 'and',
      parts: expect.arrayContaining([{ op: 'eq', column: 'signers.slug', value: 'slug-1' }]),
    });
  });

  it('reads the cancel reason only for someone who may see it, on a canceled request', async () => {
    const canceled = submissionRow({ status: 'cancelled' });
    const context = (locked: boolean, submission = canceled) => ({ signer: signerRow(), submission, locked }) as never;
    const read = () => scopedStub([], [[{ eventData: { cancelledBy: 'u', reason: ' Wrong unit ' } }]]);
    read();
    expect(await getCancelReason(context(false))).toBe('Wrong unit');
    read();
    expect(await getCancelReason(context(true))).toBeNull();
    read();
    expect(await getCancelReason(context(false, submissionRow()))).toBeNull();
    scopedStub([], [[{ eventData: { cancelledBy: 'u' } }]]);
    expect(await getCancelReason(context(false))).toBeNull();
  });

  it.each([
    ['emailed_code', coded, verified],
    ['code_waived', coded, { codeWaivedAt: new Date() }],
    ['link', submissionRow(), {}],
  ])('records on the signature how the signer was identified: %s', async (how, submission, over) => {
    givenRows({ submission, signer: signerRow(over) });
    const scoped = scopedStub([[submission]]);
    await submit(token);
    expect(scoped.tx.insert).toHaveBeenCalledWith(
      h.tables.esignEvents,
      expect.objectContaining({ eventType: 'signer_completed', eventData: expect.objectContaining({ identifiedBy: how }) }),
    );
  });
});
