/**
 * What the sender's screens read: the list page, the detail, and the
 * projections that keep a signing link, a signature and the code hashes out of
 * every response. The rows fed in HAVE those fields; the assertions are that
 * none of them comes back out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const col = (t: string, c: string) => Symbol(`${t}.${c}`);
  const T = (t: string, cols: string[]) =>
    Object.fromEntries([...cols.map((c) => [c, col(t, c)]), ['__name', t]]) as Record<string, symbol | string>;
  return {
    tables: {
      submissions: T('submissions', ['id', 'status', 'expiresAt', 'templateId', 'communityId']),
      signers: T('signers', [
        'id', 'submissionId', 'userId', 'name', 'email', 'role', 'status', 'sortOrder', 'slug', 'completedAt',
        'lastReminderAt', 'reminderCount', 'codeWaivedAt', 'codeHash', 'codeExpiresAt', 'codeSentAt',
        'codeAttempts', 'codeSends', 'codeFailures', 'accessExpiresAt', 'signedValues', 'accessTokenHash',
      ]),
      events: T('events', ['id', 'submissionId']),
      templates: T('templates', ['id', 'name', 'sourceDocumentPath']),
      users: T('users', ['id', 'fullName', 'email']),
    },
    selects: [] as Array<{ table: string; columns: Record<string, unknown>; where: unknown }>,
    results: {} as Record<string, unknown[]>,
    failTables: new Set<string>(),
    orderBys: [] as unknown[],
    paginate: vi.fn(),
  };
});

vi.mock('@propertypro/db', () => ({
  createScopedClient: () => ({
    selectFrom: (table: { __name: string }, columns: Record<string, unknown>, where: unknown) => {
      h.selects.push({ table: table.__name, columns, where });
      const promise = h.failTables.has(table.__name)
        ? Promise.reject(new Error('lookup failed'))
        : Promise.resolve(h.results[table.__name] ?? []);
      promise.catch(() => undefined);
      const self = {
        limit: () => self,
        orderBy: (...args: unknown[]) => {
          h.orderBys.push(...args);
          return self;
        },
        then: promise.then.bind(promise),
      };
      return self;
    },
  }),
  paginate: h.paginate,
  esignSubmissions: h.tables.submissions,
  esignSigners: h.tables.signers,
  esignEvents: h.tables.events,
  esignTemplates: h.tables.templates,
  users: h.tables.users,
}));

vi.mock('@propertypro/db/filters', () => {
  const tag = (op: string) => (...args: unknown[]) => ({ op, args });
  return {
    and: tag('and'),
    or: tag('or'),
    eq: tag('eq'),
    gte: tag('gte'),
    lt: tag('lt'),
    isNull: tag('isNull'),
    inArray: tag('inArray'),
    asc: tag('asc'),
  };
});

vi.mock('@propertypro/email', () => ({
  EsignCodeEmail: vi.fn(),
  sendEmail: vi.fn(),
  sendBulkEmail: vi.fn(),
  EsignInvitationEmail: vi.fn(),
  EsignCompletedEmail: vi.fn(),
  EsignUpdateEmail: vi.fn(),
}));

import {
  getSubmissionDetail,
  listSubmissionPage,
  toDetailSigner,
  toDetailSigners,
  toListSigner,
} from '../../src/lib/services/esign/views';

const SECRETS = ['SECRET-SLUG', 'SECRET-SIGNATURE', 'SECRET-CODE-HASH', 'SECRET-ACCESS-HASH'];

/** A signer row as the database has it: link, signature and hashes included. */
function row(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    submissionId: 10,
    userId: null,
    name: 'Alice Owner',
    email: 'alice@test.com',
    role: 'owner',
    status: 'pending',
    sortOrder: 0,
    slug: 'SECRET-SLUG',
    completedAt: null,
    lastReminderAt: null,
    reminderCount: 0,
    signedValues: { f1: { value: 'data:image/png;base64,SECRET-SIGNATURE' } },
    prefilledFields: { unit: '101' },
    codeWaivedAt: null,
    codeHash: 'SECRET-CODE-HASH',
    codeExpiresAt: null,
    codeSentAt: null,
    codeAttempts: 0,
    codeSends: 0,
    codeFailures: 0,
    accessTokenHash: 'SECRET-ACCESS-HASH',
    accessExpiresAt: null,
    ...over,
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function expectNoSecrets(value: unknown) {
  const json = JSON.stringify(value);
  for (const secret of SECRETS) expect(json).not.toContain(secret);
  for (const key of ['signedValues', 'prefilledFields', 'codeHash', 'accessTokenHash']) {
    expect(json).not.toContain(`"${key}"`);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  h.selects.length = 0;
  h.orderBys.length = 0;
  h.results = {};
  h.failTables.clear();
});

describe('toDetailSigner', () => {
  it('is built field by field: a row full of secrets comes out with none of them', () => {
    const out = toDetailSigner(row(), { requireCode: true });
    expect(Object.keys(out).sort()).toEqual(
      [
        'codeState', 'codeWaived', 'completedAt', 'email', 'id', 'lastReminderAt', 'name', 'reminderCount',
        'role', 'sortOrder', 'status', 'userId',
      ].sort(),
    );
    expectNoSecrets(out);
  });

  describe('codeState', () => {
    const now = new Date();
    const live = { codeHash: 'SECRET-CODE-HASH', codeExpiresAt: new Date(now.getTime() + 5 * MINUTE), codeAttempts: 0 };
    const state = (sub: { requireCode: boolean }, over: Record<string, unknown>) =>
      toDetailSigner(row(over), sub, now).codeState;

    it('is none when the request asks for no code, even if the row holds a live one', () => {
      expect(state({ requireCode: false }, live)).toBe('none');
    });
    it('is none when they were let through, and says so', () => {
      expect(state({ requireCode: true }, { ...live, codeWaivedAt: now })).toBe('none');
      expect(toDetailSigner(row({ codeWaivedAt: now }), { requireCode: true }).codeWaived).toBe(true);
    });
    it('is sent while a code is out that could still be entered', () => {
      expect(state({ requireCode: true }, live)).toBe('sent');
    });
    it('is none when the code ran out, or its tries were used up', () => {
      expect(state({ requireCode: true }, { ...live, codeExpiresAt: new Date(now.getTime() - MINUTE) })).toBe('none');
      expect(state({ requireCode: true }, { ...live, codeAttempts: 5 })).toBe('none');
    });
    it('is verified while the access is still good', () => {
      expect(state({ requireCode: true }, { accessExpiresAt: new Date(now.getTime() + HOUR) })).toBe('verified');
      expect(state({ requireCode: true }, { accessExpiresAt: new Date(now.getTime() - HOUR) })).toBe('none');
    });
    it('is locked_out after too many wrong entries, or too many codes used with none left to enter', () => {
      expect(state({ requireCode: true }, { codeFailures: 15 })).toBe('locked_out');
      expect(state({ requireCode: true }, { codeSends: 10 })).toBe('locked_out');
      // A code that is out may still be entered after the last send was used.
      expect(state({ requireCode: true }, { codeSends: 10, ...live })).toBe('sent');
    });
    it('puts a lockout ahead of a verification that has not yet lapsed', () => {
      expect(state({ requireCode: true }, { codeFailures: 15, accessExpiresAt: new Date(now.getTime() + HOUR) })).toBe(
        'locked_out',
      );
    });
  });

  it('lists signers in signing order', () => {
    const out = toDetailSigners([row({ id: 3, sortOrder: 2 }), row({ id: 2, sortOrder: 0 }), row({ id: 1, sortOrder: 0 })], {
      requireCode: false,
    });
    expect(out.map((s) => s.id)).toEqual([1, 2, 3]);
  });
});

describe('toListSigner — the one link a list may show is your own', () => {
  const viewer = { userId: 'user-me', email: 'Me@Test.com', support: false };

  it('shows the link on the row that is yours by user id', () => {
    expect(toListSigner(row({ userId: 'user-me', email: 'other@test.com' }), viewer).ownSlug).toBe('SECRET-SLUG');
  });
  it('shows it on the row that is yours by address, ignoring case and spaces', () => {
    expect(toListSigner(row({ email: '  me@TEST.com ' }), viewer).ownSlug).toBe('SECRET-SLUG');
  });
  it('shows nobody else a link', () => {
    const out = toListSigner(row({ userId: 'someone-else', email: 'bob@test.com' }), viewer);
    expect(out.ownSlug).toBeNull();
    expectNoSecrets(out);
  });
  it('shows no link at all under a support session, even on your own row', () => {
    expect(toListSigner(row({ userId: 'user-me' }), { ...viewer, support: true }).ownSlug).toBeNull();
  });
  it('shows no link when you have no address and no id match', () => {
    expect(toListSigner(row({ email: 'me@test.com' }), { ...viewer, email: null }).ownSlug).toBeNull();
  });
  it('says whether they were let through without a code, and carries no other code field', () => {
    const out = toListSigner(row({ codeWaivedAt: new Date() }), viewer);
    expect(out.codeWaived).toBe(true);
    expect(out).not.toHaveProperty('slug');
    expect(out).not.toHaveProperty('codeState');
  });
});

describe('listSubmissionPage', () => {
  const SUB = (over: Record<string, unknown> = {}) => ({
    id: 10,
    externalId: 'ext-10',
    templateId: 5,
    status: 'pending',
    signingOrder: 'parallel',
    sendEmail: true,
    requireCode: true,
    expiresAt: null,
    completedAt: null,
    signedDocumentPath: null,
    messageSubject: 'Proxy',
    messageBody: 'SECRET-BODY',
    fieldsSchema: { version: 1, fields: [] },
    sourceDocumentPath: 'SECRET-PATH.pdf',
    createdBy: 'user-1',
    createdAt: new Date('2026-11-01'),
    updatedAt: new Date('2026-11-02'),
    ...over,
  });
  const PAGE = { nextCursor: 'c1', hasMore: true, pageSize: 25 };
  const me = { userId: 'user-me', support: false };

  function givenPage(subs: unknown[], signers: unknown[] = [], templates: unknown[] = []) {
    h.paginate.mockResolvedValue({ data: subs, pagination: PAGE });
    h.results.signers = signers;
    h.results.templates = templates;
    h.results.users = [{ id: 'user-me', email: 'me@test.com' }];
  }

  it('answers the page and its pagination, with each request leaving out the layout, message and source file', async () => {
    givenPage([SUB()], [row({ id: 1 })], [{ id: 5, name: 'Proxy Form' }]);
    const page = await listSubmissionPage(1, { cursor: 'abc', pageSize: 25 }, me);

    expect(page.pagination).toEqual(PAGE);
    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({
      id: 10,
      templateName: 'Proxy Form',
      requireCode: true,
      effectiveStatus: 'pending',
    });
    const json = JSON.stringify(page);
    for (const gone of ['SECRET-BODY', 'SECRET-PATH', 'fieldsSchema', 'messageBody', 'sourceDocumentPath']) {
      expect(json).not.toContain(gone);
    }
    expectNoSecrets(page);
  });

  it('hands the cursor and page size to the paginator, newest first', async () => {
    givenPage([SUB()]);
    await listSubmissionPage(1, { cursor: 'abc', pageSize: 25 }, me);
    expect(h.paginate).toHaveBeenCalledWith(
      expect.anything(),
      h.tables.submissions,
      { cursor: 'abc', pageSize: 25 },
      expect.not.objectContaining({ direction: 'asc' }),
    );
  });

  it('reads every signer of the page in ONE query, with explicit columns that exclude what was signed and the hashes', async () => {
    givenPage([SUB({ id: 10 }), SUB({ id: 11 }), SUB({ id: 12 })], [row({ id: 1, submissionId: 10 }), row({ id: 2, submissionId: 11 })]);
    await listSubmissionPage(1, {}, me);
    const reads = h.selects.filter((s) => s.table === 'signers');
    expect(reads).toHaveLength(1);
    expect(Object.keys(reads[0]!.columns).length).toBeGreaterThan(5);
    for (const never of ['signedValues', 'prefilledFields', 'codeHash', 'accessTokenHash', 'codeExpiresAt']) {
      expect(reads[0]!.columns).not.toHaveProperty(never);
    }
    expect(reads[0]!.where).toMatchObject({ op: 'inArray', args: [h.tables.signers.submissionId, [10, 11, 12]] });
  });

  it('attaches each signer to its own request, in signing order, showing only the caller their own link', async () => {
    givenPage(
      [SUB({ id: 10 }), SUB({ id: 11 })],
      [
        row({ id: 3, submissionId: 10, sortOrder: 1, email: 'bob@test.com' }),
        row({ id: 1, submissionId: 10, sortOrder: 0, email: 'me@test.com' }),
        row({ id: 2, submissionId: 11 }),
      ],
    );
    const page = await listSubmissionPage(1, {}, me);
    expect(page.data[0]!.signers.map((s) => s.id)).toEqual([1, 3]);
    expect(page.data[0]!.signers.map((s) => s.ownSlug)).toEqual(['SECRET-SLUG', null]);
    expect(page.data[1]!.signers).toHaveLength(1);
  });

  it('shows no link at all under a support session, and does not look the viewer up', async () => {
    givenPage([SUB()], [row({ id: 1, userId: 'user-me', email: 'me@test.com' })]);
    const page = await listSubmissionPage(1, {}, { userId: 'user-me', support: true });
    expect(page.data[0]!.signers[0]!.ownSlug).toBeNull();
    expect(h.selects.some((s) => s.table === 'users')).toBe(false);
  });

  it('still answers when the viewer address cannot be looked up, with userId matches only', async () => {
    givenPage([SUB()], [row({ id: 1, userId: 'user-me' }), row({ id: 2, userId: null, email: 'me@test.com' })]);
    h.failTables.add('users');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = await listSubmissionPage(1, {}, me);
    expect(page.data[0]!.signers.map((s) => s.ownSlug)).toEqual(['SECRET-SLUG', null]);
  });

  it('names a template once per template and looks up none for a one-off send', async () => {
    givenPage([SUB({ id: 10, templateId: 5 }), SUB({ id: 11, templateId: 5 }), SUB({ id: 12, templateId: null })], [], [
      { id: 5, name: 'Proxy Form' },
    ]);
    const page = await listSubmissionPage(1, {}, me);
    expect(page.data.map((r) => r.templateName)).toEqual(['Proxy Form', 'Proxy Form', null]);
    expect(h.selects.filter((s) => s.table === 'templates')).toHaveLength(1);

    h.selects.length = 0;
    givenPage([SUB({ templateId: null })]);
    await listSubmissionPage(1, {}, me);
    expect(h.selects.some((s) => s.table === 'templates')).toBe(false);
  });

  it('asks for nothing more when the page is empty', async () => {
    h.paginate.mockResolvedValue({ data: [], pagination: { nextCursor: null, hasMore: false, pageSize: 50 } });
    const page = await listSubmissionPage(1, {}, me);
    expect(page.data).toEqual([]);
    expect(h.selects).toEqual([]);
  });

  it('computes an effective status of expired for a pending request past its date', async () => {
    givenPage([SUB({ expiresAt: new Date(Date.now() - HOUR) })]);
    expect((await listSubmissionPage(1, {}, me)).data[0]!.effectiveStatus).toBe('expired');
  });

  describe('the status filter is pushed into SQL, so a page is never short', () => {
    const whereFor = async (status?: string) => {
      givenPage([SUB()]);
      await listSubmissionPage(1, { status: status as never }, me);
      return h.paginate.mock.calls[0]![3].where as { op: string; args: Array<{ op: string; args: unknown[] }> } | undefined;
    };

    it('adds no filter without one', async () => {
      expect(await whereFor()).toBeUndefined();
    });
    it('filters a stored status by equality', async () => {
      expect(await whereFor('completed')).toEqual({ op: 'eq', args: [h.tables.submissions.status, 'completed'] });
    });
    it('pending is stored pending with no expiry or one not yet reached', async () => {
      const where = await whereFor('pending');
      expect(where!.op).toBe('and');
      expect(where!.args[0]).toEqual({ op: 'eq', args: [h.tables.submissions.status, 'pending'] });
      expect(where!.args[1]!.op).toBe('or');
      expect(where!.args[1]!.args.map((a) => (a as { op: string }).op)).toEqual(['isNull', 'gte']);
    });
    it('expired is stored pending with an expiry already passed', async () => {
      const where = await whereFor('expired');
      expect(where!.args[0]).toEqual({ op: 'eq', args: [h.tables.submissions.status, 'pending'] });
      expect((where!.args[1] as { op: string }).op).toBe('lt');
    });
  });
});

describe('getSubmissionDetail', () => {
  const SUB = (over: Record<string, unknown> = {}) => ({
    id: 10,
    templateId: null,
    status: 'pending',
    requireCode: true,
    expiresAt: null,
    sourceDocumentPath: 'sent/own.pdf',
    messageBody: 'hello',
    ...over,
  });
  const EVENT = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    submissionId: 10,
    signerId: null,
    eventType: 'created',
    eventData: {},
    createdAt: new Date(),
    ...over,
  });

  function givenDetail(over: { sub?: Record<string, unknown>; events?: unknown[]; signers?: unknown[]; templates?: unknown[]; users?: unknown[] } = {}) {
    h.results.submissions = [SUB(over.sub)];
    h.results.signers = over.signers ?? [row()];
    h.results.events = over.events ?? [EVENT(1)];
    h.results.templates = over.templates ?? [];
    h.results.users = over.users ?? [];
  }

  it('is not found for a request that is not there', async () => {
    h.results.submissions = [];
    await expect(getSubmissionDetail(1, 99)).rejects.toThrow('We could not find this request.');
  });

  it('answers signers as the detail shows them, with no link, signature or hash', async () => {
    givenDetail();
    const detail = await getSubmissionDetail(1, 10);
    expect(detail.signers).toHaveLength(1);
    expect(detail.signers[0]).toMatchObject({ codeWaived: false, codeState: 'none' });
    expectNoSecrets(detail.signers);
    const read = h.selects.find((s) => s.table === 'signers')!;
    for (const never of ['slug', 'signedValues', 'prefilledFields', 'accessTokenHash']) {
      expect(read.columns).not.toHaveProperty(never);
    }
  });

  it('names who each row was about at the time, from the corrections that came after it', async () => {
    givenDetail({
      events: [
        EVENT(1, { signerId: 5, eventType: 'opened' }),
        EVENT(2, { signerId: 5, eventType: 'signer_corrected', eventData: { from: { name: 'Ann', email: 'ann@x.test' }, to: { name: 'Bob', email: 'bob@x.test' }, newLink: true } }),
        EVENT(3, { signerId: 5, eventType: 'opened' }),
      ],
    });
    expect((await getSubmissionDetail(1, 10)).events.map((e) => e.signerThen)).toEqual(['Ann (ann@x.test)', null, null]);
  });

  it('names the template, for a request with no subject of its own', async () => {
    givenDetail({ sub: { templateId: 3 }, templates: [{ id: 3, name: 'Proxy form', sourceDocumentPath: 't.pdf' }] });
    expect((await getSubmissionDetail(1, 10)).templateName).toBe('Proxy form');
    givenDetail();
    expect((await getSubmissionDetail(1, 10)).templateName).toBeNull();
  });

  it('reads the history oldest first, by id', async () => {
    givenDetail({ events: [EVENT(1), EVENT(2)] });
    await getSubmissionDetail(1, 10);
    expect(h.orderBys).toContainEqual({ op: 'asc', args: [h.tables.events.id] });
  });

  it('names who acted on an event, from `by` and from `cancelledBy`, in one lookup', async () => {
    givenDetail({
      events: [
        EVENT(1),
        EVENT(2, { eventType: 'code_required', eventData: { by: 'user-a' } }),
        EVENT(3, { eventType: 'cancelled', eventData: { cancelledBy: 'user-b', reason: 'x' } }),
        EVENT(4, { eventType: 'link_revealed', eventData: { by: 'user-a' } }),
      ],
      users: [
        { id: 'user-a', fullName: 'Pat Manager' },
        { id: 'user-b', fullName: 'Rae Root' },
      ],
    });
    const detail = await getSubmissionDetail(1, 10);
    expect(detail.events.map((e) => e.actorName)).toEqual([null, 'Pat Manager', 'Rae Root', 'Pat Manager']);
    const lookups = h.selects.filter((s) => s.table === 'users');
    expect(lookups).toHaveLength(1);
    expect(lookups[0]!.where).toMatchObject({ op: 'inArray', args: [h.tables.users.id, ['user-a', 'user-b']] });
  });

  it('looks nobody up when no event names a person', async () => {
    givenDetail();
    await getSubmissionDetail(1, 10);
    expect(h.selects.some((s) => s.table === 'users')).toBe(false);
  });

  it('costs the names, not the page, when the lookup fails', async () => {
    givenDetail({ events: [EVENT(1, { eventData: { by: 'user-a' } })] });
    h.failTables.add('users');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const detail = await getSubmissionDetail(1, 10);
    expect(detail.events).toHaveLength(1);
    expect(detail.events[0]!.actorName).toBeNull();
    expect(detail.signers).toHaveLength(1);
  });

  it("answers the PDF the request was sent with: its own, else its template's", async () => {
    givenDetail();
    expect((await getSubmissionDetail(1, 10)).sourceDocumentPath).toBe('sent/own.pdf');

    h.selects.length = 0;
    givenDetail({
      sub: { templateId: 5, sourceDocumentPath: null },
      templates: [{ id: 5, sourceDocumentPath: 'templates/t.pdf' }],
    });
    expect((await getSubmissionDetail(1, 10)).sourceDocumentPath).toBe('templates/t.pdf');

    givenDetail({ sub: { templateId: null, sourceDocumentPath: null } });
    expect((await getSubmissionDetail(1, 10)).sourceDocumentPath).toBeNull();
  });

  it('carries requireCode and an effective status on the request', async () => {
    givenDetail({ sub: { expiresAt: new Date(Date.now() - HOUR) } });
    const { submission } = await getSubmissionDetail(1, 10);
    expect(submission.requireCode).toBe(true);
    expect(submission.effectiveStatus).toBe('expired');
  });
});
