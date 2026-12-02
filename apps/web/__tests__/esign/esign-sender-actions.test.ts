/**
 * What a sender can do to a request that is already out: fix a signer, send an
 * invitation again, move the expiry, ask for or waive the emailed code, copy a
 * link. Rows are scripted per table; every write is recorded with the order it
 * happened in, so "event and audit commit with the change" and "email goes out
 * after the commit" are read off the log, not assumed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const T = (name: string) => ({
    id: Symbol(`${name}.id`),
    submissionId: Symbol(`${name}.submissionId`),
    signerId: Symbol(`${name}.signerId`),
    eventType: Symbol(`${name}.eventType`),
    status: Symbol(`${name}.status`),
    name: Symbol(`${name}.name`),
    sortOrder: Symbol(`${name}.sortOrder`),
    accessTokenHash: Symbol(`${name}.accessTokenHash`),
    __name: name,
  });
  return {
    tables: {
      submissions: T('submissions'),
      signers: T('signers'),
      events: T('events'),
      communities: T('communities'),
    },
    log: [] as string[],
    reads: {} as Record<string, unknown[][]>,
    updateResults: {} as Record<string, unknown[][]>,
    updates: [] as Array<{ table: string; values: Record<string, unknown>; where?: unknown }>,
    locks: [] as string[],
    inserts: [] as Array<{ table: string; data: Record<string, unknown> }>,
    audits: [] as Array<Record<string, unknown>>,
    insertFails: false,
    readTables: [] as string[],
    sendInvitations: vi.fn(),
    issueCode: vi.fn(),
    logAuditEvent: vi.fn(),
  };
});

vi.mock('@propertypro/db', () => ({
  createScopedClient: () => scoped(),
  communities: h.tables.communities,
  esignEvents: h.tables.events,
  esignSigners: h.tables.signers,
  esignSubmissions: h.tables.submissions,
  logAuditEvent: h.logAuditEvent,
}));

vi.mock('@propertypro/db/filters', () => ({
  and: (...args: unknown[]) => ({ op: 'and', args }),
  or: (...args: unknown[]) => ({ op: 'or', args }),
  eq: (...args: unknown[]) => ({ op: 'eq', args }),
  inArray: (...args: unknown[]) => ({ op: 'inArray', args }),
  isNull: (...args: unknown[]) => ({ op: 'isNull', args }),
}));

vi.mock('../../src/lib/services/esign/notifications', () => ({
  sendInvitations: h.sendInvitations,
  requestDocumentName: vi.fn(async () => 'Proxy form'),
}));

vi.mock('../../src/lib/services/esign/access', () => ({
  NO_CODE: {
    codeHash: null,
    codeExpiresAt: null,
    codeSentAt: null,
    codeAttempts: 0,
    codeSends: 0,
    codeFailures: 0,
    accessTokenHash: null,
    accessExpiresAt: null,
  },
  issueCode: h.issueCode,
  needsCode: (s: { requireCode?: boolean }, g: { codeWaivedAt?: Date | null }) => s.requireCode === true && !g.codeWaivedAt,
}));

vi.mock('../../src/lib/services/esign/signed-copy', () => ({
  signedCopyState: ({ submission, signer }: { submission: { status: string; copyGone?: boolean }; signer: { status: string } }) => ({
    state: submission.status === 'completed' && signer.status === 'completed' && !submission.copyGone ? 'available' : 'none',
  }),
}));

import {
  changeExpiry,
  correctSigner,
  resendCode,
  resendInvitation,
  revealLink,
  setCodeRequired,
  waiveCode,
} from '../../src/lib/services/esign/sender-actions';

const tableName = (table: unknown) => (table as { __name: string }).__name;

function builder(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const self = {
    for: (strength: string) => {
      h.locks.push(strength);
      return self;
    },
    limit: () => self,
    orderBy: () => self,
    then: promise.then.bind(promise),
  };
  return self;
}

function scoped() {
  const client = {
    selectFrom: (table: unknown) => {
      const name = tableName(table);
      h.readTables.push(name);
      h.log.push(`read ${name}`);
      const queue = h.reads[name] ?? [];
      return builder(queue.length > 1 ? (queue.shift() as unknown[]) : (queue[0] ?? []));
    },
    update: async (table: unknown, values: Record<string, unknown>, where?: unknown) => {
      const name = tableName(table);
      h.updates.push({ table: name, values, where });
      h.log.push(`update ${name}`);
      const queue = h.updateResults[name];
      return queue ? (queue.length > 1 ? (queue.shift() as unknown[]) : queue[0]!) : [{ id: 1 }];
    },
    insert: async (table: unknown, data: Record<string, unknown>) => {
      const name = tableName(table);
      h.log.push(`insert ${name}`);
      if (h.insertFails) throw new Error('insert failed');
      h.inserts.push({ table: name, data });
      return [{ id: 1 }];
    },
    logAudit: async (params: Record<string, unknown>) => {
      h.log.push('audit');
      h.audits.push(params);
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      h.log.push('begin');
      const result = await fn(client);
      h.log.push('commit');
      return result;
    },
  };
  return client;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function submission(over: Record<string, unknown> = {}) {
  return {
    id: 10,
    externalId: 'ext-10',
    status: 'pending',
    signingOrder: 'parallel',
    sendEmail: true,
    requireCode: false,
    expiresAt: null,
    createdBy: 'user-creator',
    templateId: null,
    messageSubject: 'Proxy form',
    messageBody: null,
    updatedAt: new Date(),
    ...over,
  };
}

function signer(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    communityId: 1,
    submissionId: 10,
    externalId: `sg-${id}`,
    userId: 'user-old',
    email: `signer${id}@example.test`,
    name: `Signer ${id}`,
    role: `role${id}`,
    slug: `slug-${id}`,
    sortOrder: id - 1,
    status: 'pending',
    reminderCount: 2,
    codeWaivedAt: null,
    ...over,
  };
}

/** One call to `selectFrom` per table, in the order the code reads them. */
function given(opts: { submission?: Record<string, unknown>; signers?: Array<Record<string, unknown>>; events?: unknown[] } = {}) {
  const signers = opts.signers ?? [signer(1)];
  h.reads.submissions = [[submission(opts.submission)]];
  h.reads.signers = [signers];
  h.reads.events = [opts.events ?? []];
  h.reads.communities = [[{ name: 'Sunset Condos' }]];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.log.length = 0;
  h.updates.length = 0;
  h.inserts.length = 0;
  h.audits.length = 0;
  h.readTables.length = 0;
  h.locks.length = 0;
  h.reads = {};
  h.updateResults = {};
  h.insertFails = false;
  h.sendInvitations.mockImplementation(async (args: { inviteIds: number[] }) =>
    args.inviteIds.map((signerId) => ({ signerId, sent: true })),
  );
  h.issueCode.mockResolvedValue({ sentTo: 's•••@example.test' });
  h.logAuditEvent.mockResolvedValue(undefined);
});

const eventsOf = (type: string) => h.inserts.filter((i) => i.table === 'events' && i.data.eventType === type);
const refuse = (promise: Promise<unknown>, message: string | RegExp) => expect(promise).rejects.toThrow(message);

// ---------------------------------------------------------------------------
describe('correctSigner', () => {
  const fix = (input: { name?: string; email?: string }, id = 1) => correctSigner(1, 'user-mgr', 10, id, input, 'req-1');

  it('a new address makes a new link, a new person and a new code, in one transaction with its event and audit row', async () => {
    given();
    const result = await fix({ email: '  New.Person@Example.TEST ' });

    const update = h.updates.find((u) => u.table === 'signers')!.values;
    expect(update).toMatchObject({
      email: 'new.person@example.test',
      status: 'pending',
      openedAt: null,
      userId: null,
      reminderCount: 0,
      lastReminderAt: null,
      codeWaivedAt: null,
      codeHash: null,
      codeExpiresAt: null,
      codeSentAt: null,
      codeAttempts: 0,
      codeSends: 0,
      codeFailures: 0,
      accessTokenHash: null,
      accessExpiresAt: null,
    });
    expect(typeof update.slug).toBe('string');
    expect(update.slug).not.toBe('slug-1');
    expect(update).not.toHaveProperty('name');

    expect(eventsOf('signer_corrected')[0]!.data).toMatchObject({
      signerId: 1,
      eventData: {
        by: 'user-mgr',
        from: { name: 'Signer 1', email: 'signer1@example.test' },
        to: { name: 'Signer 1', email: 'new.person@example.test' },
        newLink: true,
      },
    });
    expect(h.audits).toHaveLength(1);
    expect(h.audits[0]).toMatchObject({ action: 'esign_signer_corrected', resourceId: '1', userId: 'user-mgr' });
    expect(JSON.stringify(h.audits[0])).not.toContain('slug');
    // Update, event and audit all sit between begin and commit.
    expect(h.log.slice(h.log.indexOf('begin'), h.log.indexOf('commit') + 1)).toEqual(
      expect.arrayContaining(['update signers', 'insert events', 'audit']),
    );
    expect(result).toEqual({ emailed: true });
  });

  it('locks the request row before the signer row', async () => {
    given();
    await fix({ email: 'new@example.test' });
    const inTx = h.log.slice(h.log.indexOf('begin'));
    expect(inTx.indexOf('read submissions')).toBeGreaterThan(-1);
    expect(inTx.indexOf('read submissions')).toBeLessThan(inTx.indexOf('read signers'));
  });

  it('emails the new address only after the commit, with a corrected invitation to that one signer', async () => {
    given({ signers: [signer(1), signer(2)] });
    h.sendInvitations.mockImplementationOnce(async (args: { inviteIds: number[] }) => {
      h.log.push('email');
      return args.inviteIds.map((signerId) => ({ signerId, sent: true }));
    });
    await fix({ email: 'new@example.test' });
    expect(h.log.indexOf('email')).toBeGreaterThan(h.log.indexOf('commit'));
    expect(h.sendInvitations).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 1, inviteIds: [1], kind: 'corrected' }),
    );
  });

  it('reports that the invitation did not go out', async () => {
    given();
    h.sendInvitations.mockResolvedValueOnce([{ signerId: 1, sent: false }]);
    await expect(fix({ email: 'new@example.test' })).resolves.toEqual({ emailed: false });
  });

  it('a name alone keeps the link, the code and the account, and emails nobody', async () => {
    given();
    const result = await fix({ name: '  Priya   Raman ' });
    const update = h.updates.find((u) => u.table === 'signers')!.values;
    expect(update).toMatchObject({ name: 'Priya Raman' });
    for (const key of ['slug', 'email', 'status', 'userId', 'reminderCount', 'codeHash', 'accessTokenHash', 'codeWaivedAt']) {
      expect(update).not.toHaveProperty(key);
    }
    expect(eventsOf('signer_corrected')[0]!.data.eventData).toMatchObject({ newLink: false, to: { name: 'Priya Raman' } });
    expect(h.sendInvitations).not.toHaveBeenCalled();
    expect(result).toEqual({ emailed: null });
  });

  it('sends nothing when the request does not send email, or it is not their turn yet', async () => {
    given({ submission: { sendEmail: false } });
    await expect(fix({ email: 'new@example.test' })).resolves.toEqual({ emailed: null });

    h.reads = {};
    given({ submission: { signingOrder: 'sequential' }, signers: [signer(1), signer(2)] });
    await expect(fix({ email: 'new@example.test' }, 2)).resolves.toEqual({ emailed: null });
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('says so when nothing changed, and writes nothing', async () => {
    given();
    await refuse(fix({ name: 'Signer 1', email: 'SIGNER1@example.test' }), 'Nothing was changed.');
    expect(h.updates).toEqual([]);
    expect(h.inserts).toEqual([]);
  });

  it('refuses an address that is not one, a blank name and a name over 200 characters, before touching anything', async () => {
    given();
    await refuse(fix({ email: 'not-an-email' }), 'Enter a valid email address.');
    await refuse(fix({ name: ' ​ ' }), /Enter a name/);
    await refuse(fix({ name: 'x'.repeat(201) }), /Enter a name/);
    await refuse(fix({}), /new name or email/);
    expect(h.readTables).toEqual([]);
  });

  it.each([
    ['completed', 'They have already signed.'],
    ['declined', /no longer waiting/],
  ])('refuses a signer who is %s', async (status, message) => {
    given({ signers: [signer(1, { status })] });
    await refuse(fix({ email: 'new@example.test' }), message);
    expect(h.updates).toEqual([]);
  });

  it.each([['completed'], ['cancelled'], ['declined']])('refuses when the request is %s', async (status) => {
    given({ submission: { status } });
    await refuse(fix({ email: 'new@example.test' }), /no longer open/);
  });

  it('refuses when the request has run out', async () => {
    given({ submission: { expiresAt: new Date(Date.now() - DAY) } });
    await refuse(fix({ email: 'new@example.test' }), /no longer open/);
    expect(h.updates).toEqual([]);
  });

  it('loses the race to a signature that committed first: the update matches nothing, and no event or email follows', async () => {
    given();
    h.updateResults.signers = [[]];
    await refuse(fix({ email: 'new@example.test' }), 'They have already signed.');
    expect(h.inserts).toEqual([]);
    expect(h.audits).toEqual([]);
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('is not found for a signer of another request', async () => {
    given({ signers: [signer(1)] });
    h.reads.signers = [[]];
    await refuse(fix({ email: 'new@example.test' }), 'Signer not found');
  });
});

// ---------------------------------------------------------------------------
describe('resendInvitation', () => {
  const resend = () => resendInvitation(1, 'user-mgr', 10, 1, 'req-2');
  const invitationEvent = (eventType: string, ageMs: number, id = 1) => ({
    id,
    signerId: 1,
    eventType,
    eventData: { kind: 'created' },
    createdAt: new Date(Date.now() - ageMs),
  });

  it('sends it again when the last invitation failed, and records who asked', async () => {
    given({ events: [invitationEvent('invitation_failed', 10 * MINUTE)] });
    await resend();
    expect(h.sendInvitations).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 1, inviteIds: [1], kind: 'resent' }),
    );
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'esign_invitation_resent', userId: 'user-mgr', resourceId: '1', communityId: 1 }),
    );
  });

  it('sends it when they were never invited', async () => {
    given({ events: [] });
    await resend();
    expect(h.sendInvitations).toHaveBeenCalledTimes(1);
  });

  it('sends it when a failed invitation came after an older success', async () => {
    given({
      events: [invitationEvent('invitation_sent', 20 * MINUTE, 1), invitationEvent('invitation_failed', 10 * MINUTE, 2)],
    });
    await resend();
    expect(h.sendInvitations).toHaveBeenCalledTimes(1);
  });

  it('refuses when their invitation went out, and points to Send Reminder', async () => {
    given({ events: [invitationEvent('invitation_sent', 10 * MINUTE)] });
    await refuse(resend(), /Send Reminder/);
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('refuses a second attempt within a minute of the last one', async () => {
    given({ events: [invitationEvent('invitation_failed', 20_000)] });
    await refuse(resend(), /just tried to send/);
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('refuses a request that does not send email, saying to copy the link or send a reminder', async () => {
    given({ submission: { sendEmail: false } });
    await refuse(resend(), /Copy their link or send a reminder/);
  });

  it('refuses when it is not their turn, they have signed, or the request has closed', async () => {
    given({ submission: { signingOrder: 'sequential' }, signers: [signer(1, { status: 'pending' }), signer(2)] });
    await expect(resendInvitation(1, 'u', 10, 2)).rejects.toThrow(/not their turn/);
    given({ signers: [signer(1, { status: 'completed' })] });
    await refuse(resend(), 'They have already signed.');
    given({ submission: { status: 'cancelled' } });
    await refuse(resend(), /no longer open/);
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('answers 502 and writes no audit row when the provider refuses it', async () => {
    given({ events: [] });
    h.sendInvitations.mockResolvedValueOnce([{ signerId: 1, sent: false }]);
    await expect(resend()).rejects.toMatchObject({ statusCode: 502, code: 'ESIGN_INVITATION_NOT_SENT' });
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
describe('changeExpiry', () => {
  const FUTURE = () => new Date(Date.now() + 30 * DAY);
  const change = (to: Date | null) => changeExpiry(1, 'user-mgr', 10, to, 'req-3');

  it('sets it, recording from and to, with the audit row, in one transaction', async () => {
    const from = new Date(Date.now() + 5 * DAY);
    given({ submission: { expiresAt: from } });
    const to = FUTURE();
    await change(to);
    expect(h.updates.find((u) => u.table === 'submissions')!.values).toMatchObject({ expiresAt: to });
    expect(eventsOf('expiry_changed')[0]!.data.eventData).toEqual({
      by: 'user-mgr',
      from: from.toISOString(),
      to: to.toISOString(),
    });
    expect(h.audits[0]).toMatchObject({ action: 'esign_expiry_changed', resourceId: '10' });
    expect(h.log.slice(h.log.indexOf('begin'), h.log.indexOf('commit') + 1)).toEqual(
      expect.arrayContaining(['update submissions', 'insert events', 'audit']),
    );
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('clears it with null', async () => {
    given({ submission: { expiresAt: FUTURE() } });
    await change(null);
    expect(eventsOf('expiry_changed')[0]!.data.eventData).toMatchObject({ to: null });
  });

  it('refuses a date that is not in the future, and one more than a year out', async () => {
    given();
    await refuse(change(new Date(Date.now() - MINUTE)), 'Choose a date in the future.');
    await refuse(change(new Date(Date.now() + 366 * DAY)), 'Choose a date within the next year.');
    expect(h.readTables).toEqual([]);
  });

  it('accepts a date 364 days out', async () => {
    given();
    await expect(change(new Date(Date.now() + 364 * DAY))).resolves.toBeUndefined();
  });

  it('reopens a request that had run out: it emails the open signers whose turn it is, after the commit', async () => {
    given({
      submission: { expiresAt: new Date(Date.now() - DAY), signingOrder: 'sequential' },
      signers: [signer(1, { status: 'opened' }), signer(2), signer(3, { status: 'completed', sortOrder: 0 })],
    });
    h.sendInvitations.mockImplementationOnce(async (args: { inviteIds: number[] }) => {
      h.log.push('email');
      return args.inviteIds.map((signerId) => ({ signerId, sent: true }));
    });
    await change(FUTURE());
    expect(h.sendInvitations).toHaveBeenCalledWith(
      // Signer 2 is blocked by signer 1, and signer 3 has signed.
      expect.objectContaining({ kind: 'reopened', inviteIds: [1] }),
    );
    expect(h.log.indexOf('email')).toBeGreaterThan(h.log.indexOf('commit'));
  });

  it('reopens without email when the request does not send email', async () => {
    given({ submission: { expiresAt: new Date(Date.now() - DAY), sendEmail: false } });
    await change(FUTURE());
    expect(eventsOf('expiry_changed')).toHaveLength(1);
    expect(h.sendInvitations).not.toHaveBeenCalled();
  });

  it('writes nothing when the date is the one it already has', async () => {
    const same = FUTURE();
    given({ submission: { expiresAt: same } });
    await change(new Date(same.getTime()));
    expect(h.updates).toEqual([]);
    expect(h.inserts).toEqual([]);
  });

  it('refuses when everyone has already signed, and when the request is closed', async () => {
    given({ signers: [signer(1, { status: 'completed' })] });
    await refuse(change(FUTURE()), 'Everyone has already signed.');
    given({ submission: { status: 'cancelled' } });
    await refuse(change(FUTURE()), /no longer open/);
  });

  it('loses the race to a cancel that committed first: the update matches nothing, and no event follows', async () => {
    given();
    h.updateResults.submissions = [[]];
    await refuse(change(FUTURE()), /no longer open/);
    expect(h.inserts).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('setCodeRequired', () => {
  const set = (on: boolean) => setCodeRequired(1, 'user-mgr', 10, on, 'req-4');

  it('asks for a code: update, code_required event and audit row together', async () => {
    given({ submission: { requireCode: false } });
    await set(true);
    expect(h.updates.find((u) => u.table === 'submissions')!.values).toMatchObject({ requireCode: true });
    expect(eventsOf('code_required')[0]!.data.eventData).toEqual({ by: 'user-mgr' });
    expect(h.audits[0]).toMatchObject({ action: 'esign_code_required' });
    expect(h.log.slice(h.log.indexOf('begin'), h.log.indexOf('commit') + 1)).toEqual(
      expect.arrayContaining(['update submissions', 'insert events', 'audit']),
    );
  });

  it('stops asking: code_not_required', async () => {
    given({ submission: { requireCode: true } });
    await set(false);
    expect(eventsOf('code_not_required')).toHaveLength(1);
    expect(h.updates[0]!.values).toMatchObject({ requireCode: false });
  });

  it('records nothing when the answer is already what was asked', async () => {
    given({ submission: { requireCode: true } });
    await set(true);
    expect(h.updates).toEqual([]);
    expect(h.inserts).toEqual([]);
    expect(h.audits).toEqual([]);
  });

  it('refuses once the request is no longer open, including one that ran out', async () => {
    given({ submission: { status: 'completed' } });
    await refuse(set(true), /no longer open/);
    given({ submission: { expiresAt: new Date(Date.now() - DAY) } });
    await refuse(set(true), /no longer open/);
  });
});

// ---------------------------------------------------------------------------
describe('waiveCode', () => {
  const waive = (on: boolean, reason?: string | null) => waiveCode(1, 'user-mgr', 10, 1, on, reason, 'req-5');

  it('lets them in: sets the waiver, voids any code and access they held, records who and why', async () => {
    given({ submission: { requireCode: true } });
    await waive(true, '  Has​ no   email access ');
    const update = h.updates.find((u) => u.table === 'signers')!.values;
    expect(update.codeWaivedAt).toBeInstanceOf(Date);
    expect(update).toMatchObject({ codeHash: null, accessTokenHash: null, accessExpiresAt: null, codeFailures: 0 });
    expect(eventsOf('code_waived')[0]!.data).toMatchObject({
      signerId: 1,
      eventData: { by: 'user-mgr', reason: 'Has no email access' },
    });
    expect(h.audits[0]).toMatchObject({ action: 'esign_code_waived' });
  });

  it('keeps a blank reason as null and cuts a long one at 300 characters', async () => {
    given({ submission: { requireCode: true } });
    await waive(true, '   ');
    expect(eventsOf('code_waived')[0]!.data.eventData).toEqual({ by: 'user-mgr', reason: null });
    h.inserts.length = 0;
    given({ submission: { requireCode: true } });
    await waive(true, 'y'.repeat(500));
    expect((eventsOf('code_waived')[0]!.data.eventData as { reason: string }).reason).toHaveLength(300);
  });

  it('never cuts a reason through the middle of a character', async () => {
    given({ submission: { requireCode: true } });
    await waive(true, `${'y'.repeat(299)}🙂 and more`);
    const reason = (eventsOf('code_waived')[0]!.data.eventData as { reason: string }).reason;
    expect(reason).toBe(`${'y'.repeat(299)}🙂`);
  });

  it('keeps the addresses out of the audit trail, which can never be corrected', async () => {
    given({});
    await correctSigner(1, 'user-mgr', 10, 1, { email: 'fixed@example.com' });
    expect(JSON.stringify(h.audits)).not.toContain('@');
    expect(eventsOf('signer_corrected')[0]!.data.eventData).toMatchObject({ to: { email: 'fixed@example.com' } });
  });

  it('takes the waiver back: null, with a code_waiver_removed event', async () => {
    given({ submission: { requireCode: true }, signers: [signer(1, { codeWaivedAt: new Date() })] });
    await waive(false);
    expect(h.updates.find((u) => u.table === 'signers')!.values).toMatchObject({ codeWaivedAt: null });
    expect(eventsOf('code_waiver_removed')[0]!.data.eventData).toEqual({ by: 'user-mgr' });
  });

  it('records nothing when they are already in that state', async () => {
    given({ submission: { requireCode: true } });
    await waive(false);
    given({ submission: { requireCode: true }, signers: [signer(1, { codeWaivedAt: new Date() })] });
    await waive(true);
    expect(h.updates).toEqual([]);
    expect(h.inserts).toEqual([]);
  });

  it('refuses where no code is asked, for a signer who has signed, and on a closed request', async () => {
    given({ submission: { requireCode: false } });
    await refuse(waive(true), /does not ask for a code/);
    given({ submission: { requireCode: true }, signers: [signer(1, { status: 'completed' })] });
    await refuse(waive(true), 'They have already signed.');
    given({ submission: { requireCode: true, status: 'cancelled' } });
    await refuse(waive(true), /no longer open/);
  });

  it('loses the race to a signature that committed first', async () => {
    given({ submission: { requireCode: true } });
    h.updateResults.signers = [[]];
    await refuse(waive(true), 'They have already signed.');
    expect(h.inserts).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('resendCode', () => {
  const send = (id = 1) => resendCode(1, 'user-mgr', 10, id, 'req-6');

  it('sends a code as the manager, naming the community and the document, and records the audit row', async () => {
    given({ submission: { requireCode: true } });
    await expect(send()).resolves.toEqual({ sentTo: 's•••@example.test' });
    expect(h.issueCode).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      { communityName: 'Sunset Condos', documentName: 'Proxy form' },
      { kind: 'manager', userId: 'user-mgr' },
      expect.any(Function),
    );
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'esign_code_resent', userId: 'user-mgr', communityId: 1 }),
    );
  });

  it('refuses where no code is asked, for a signer let through, for one who signed, off their turn, and on a closed request', async () => {
    given({ submission: { requireCode: false } });
    await refuse(send(), /does not ask for a code/);
    given({ submission: { requireCode: true }, signers: [signer(1, { codeWaivedAt: new Date() })] });
    await refuse(send(), /without a code/);
    given({ submission: { requireCode: true }, signers: [signer(1, { status: 'completed' })] });
    await refuse(send(), 'They have already signed.');
    given({ submission: { requireCode: true, signingOrder: 'sequential' }, signers: [signer(1), signer(2)] });
    await refuse(send(2), /not their turn/);
    given({ submission: { requireCode: true, status: 'declined' } });
    await refuse(send(), /no longer open/);
    expect(h.issueCode).not.toHaveBeenCalled();
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });

  it('re-checks the signer under the lock: a waiver or a signature that landed meanwhile stops the send', async () => {
    given({ submission: { requireCode: true } });
    await send();
    const assertStill = h.issueCode.mock.calls[0]![3] as (fresh: Record<string, unknown>) => void;
    expect(() => assertStill(signer(1))).not.toThrow();
    expect(() => assertStill(signer(1, { codeWaivedAt: new Date() }))).toThrow(/can no longer be sent a code/);
    expect(() => assertStill(signer(1, { status: 'completed' }))).toThrow(/can no longer be sent a code/);
  });

  it('passes on the wait and lockout answers the code service gives', async () => {
    given({ submission: { requireCode: true } });
    h.issueCode.mockRejectedValueOnce(Object.assign(new Error('A code was just sent.'), { statusCode: 422 }));
    await refuse(send(), 'A code was just sent.');
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
describe('revealLink', () => {
  const reveal = (id = 1) => revealLink(1, 'user-mgr', 10, id, 'req-7');

  it('records the reveal and its audit row before it answers, then returns the link', async () => {
    given();
    const answer = await reveal();
    expect(answer.url).toMatch(/\/sign\/ext-10\/slug-1$/);
    expect(eventsOf('link_revealed')[0]!.data).toMatchObject({ signerId: 1, eventData: { by: 'user-mgr' } });
    expect(h.audits[0]).toMatchObject({ action: 'esign_link_revealed', resourceId: '1' });
    expect(JSON.stringify(h.audits[0])).not.toContain('slug-1');
    expect(h.log.indexOf('insert events')).toBeLessThan(h.log.indexOf('commit'));
    expect(h.log.indexOf('read submissions')).toBeLessThan(h.log.indexOf('read signers'));
  });

  it('returns nothing when the reveal cannot be recorded', async () => {
    given();
    h.insertFails = true;
    await expect(reveal()).rejects.toThrow('insert failed');
    expect(h.audits).toEqual([]);
  });

  it('refuses a closed request, a signer who has signed, one whose turn has not come, and one with no link', async () => {
    given({ submission: { status: 'cancelled' } });
    await refuse(reveal(), /no longer open/);
    given({ submission: { expiresAt: new Date(Date.now() - DAY) } });
    await refuse(reveal(), /no longer open/);
    given({ signers: [signer(1, { status: 'completed' })] });
    await refuse(reveal(), 'They have already signed.');
    given({ submission: { signingOrder: 'sequential' } });
    // The signer row is read by id under the lock, then everyone on the request.
    h.reads.signers = [[signer(2)], [signer(1), signer(2)]];
    await refuse(reveal(2), /not their turn/);
    given({ signers: [signer(1, { slug: null })] });
    await refuse(reveal(), /no link to copy/);
    expect(h.inserts).toEqual([]);
  });
});

describe('the locks every change takes', () => {
  it('are strong enough to serialize and never the one an event row waits behind', async () => {
    given({});
    await correctSigner(1, 'user-mgr', 10, 1, { email: 'fixed@example.com' });
    given({});
    await setCodeRequired(1, 'user-mgr', 10, true);
    given({});
    await changeExpiry(1, 'user-mgr', 10, new Date(Date.now() + DAY));
    given({});
    await revealLink(1, 'user-mgr', 10, 1);
    expect(h.locks).toHaveLength(6);
    expect(new Set(h.locks)).toEqual(new Set(['no key update']));
  });
});

describe('a signer who signed and is stuck behind the code for their copy', () => {
  const done = { status: 'completed', requireCode: true };
  const signed = signer(1, { status: 'completed' });

  it('can be sent a code or let through, while their copy is there to download', async () => {
    given({ submission: done, signers: [signed] });
    await resendCode(1, 'user-mgr', 10, 1);
    const assertStill = h.issueCode.mock.calls[0]![3] as (row: unknown) => void;
    expect(() => assertStill(signed)).not.toThrow();
    given({ submission: done, signers: [signed] });
    await waiveCode(1, 'user-mgr', 10, 1, true);
    expect(eventsOf('code_waived')).toHaveLength(1);
    expect(h.updates.at(-1)!.where).toMatchObject({ args: [expect.anything(), { op: 'eq', args: [h.tables.signers.status, 'completed'] }] });
  });

  it('cannot, once the copy is gone or when they never signed', async () => {
    for (const [submission, row] of [[{ ...done, copyGone: true }, signed], [done, signer(1)]] as const) {
      given({ submission, signers: [row] });
      await refuse(resendCode(1, 'user-mgr', 10, 1), /no longer open/);
      given({ submission, signers: [row] });
      await refuse(waiveCode(1, 'user-mgr', 10, 1, true), /no longer open/);
    }
    expect(h.issueCode).not.toHaveBeenCalled();
  });

  it('is not asked at all when they signed before the code was turned on; whoever entered one is left alone', async () => {
    given({});
    await setCodeRequired(1, 'user-mgr', 10, true);
    const waived = h.updates.find((u) => u.table === 'signers')!;
    expect(waived.values).toEqual({ codeWaivedAt: expect.any(Date) });
    expect(waived.where).toMatchObject({
      op: 'and',
      args: [
        { args: [h.tables.signers.submissionId, 10] },
        { args: [h.tables.signers.status, 'completed'] },
        { op: 'isNull', args: [h.tables.signers.accessTokenHash] },
      ],
    });
    h.updates.length = 0;
    given({ submission: { requireCode: true } });
    await setCodeRequired(1, 'user-mgr', 10, false);
    expect(h.updates.filter((u) => u.table === 'signers')).toEqual([]);
  });
});

describe('resending after a correction', () => {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * MINUTE);
  const row = (id: number, eventType: string, minutesAgo: number, eventData: unknown = {}) =>
    ({ id, signerId: 1, eventType, eventData, createdAt: at(minutesAgo) });

  it('judges only what went to the address they have now', async () => {
    given({ events: [row(1, 'invitation_sent', 30), row(2, 'signer_corrected', 20, { newLink: true })] });
    await resendInvitation(1, 'user-mgr', 10, 1);
    expect(h.sendInvitations).toHaveBeenCalledTimes(1);
    given({ events: [row(1, 'invitation_failed', 30), row(2, 'signer_corrected', 20, { newLink: true }), row(3, 'invitation_sent', 19)] });
    await refuse(resendInvitation(1, 'user-mgr', 10, 1), /Use Send Reminder/);
  });
});
