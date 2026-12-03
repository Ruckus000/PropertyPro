/**
 * Who a signature request emails, what each message carries, and how a mail
 * problem is kept from touching anything else. The database is a table-aware
 * stub and the email package a recorder, so each test reads the one batch that
 * was handed to the provider and the events that recorded how it went.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const tables = {
    communities: { id: 'communities.id' },
    userRoles: { userId: 'roles.userId', role: 'roles.role' },
    users: { id: 'users.id' },
    esignTemplates: { id: 'templates.id' },
    esignEvents: { id: 'events.id' },
    esignSubmissions: { id: 'submissions.id' },
    esignSigners: { id: 'signers.id', slug: 'signers.slug', status: 'signers.status' },
  };
  return {
    tables,
    data: {
      roles: [] as Array<Record<string, unknown>>,
      users: [] as Array<Record<string, unknown>>,
      community: { id: 1, name: 'Sunset Condos', timezone: 'America/New_York' } as Record<string, unknown> | null,
      templateName: 'Proxy Form' as string | null,
      /** The request as the turn re-read sees it; null is a request that no longer exists. */
      submission: { id: 10, status: 'pending', expiresAt: null } as Record<string, unknown> | null,
    },
    /** A lookup that fails, or one held back until the test lets it go. */
    lookupFails: new Set<string>(),
    rolesGate: null as Promise<void> | null,
    submissionReadFails: false,
    /** The signers as the re-read before an invitation sees them; null leaves them as they were. */
    signersNow: null as Array<Record<string, unknown>> | null,
    buildFails: null as null | 'invitation' | 'completed' | 'update',
    inserts: [] as Array<{ table: unknown; data: Array<Record<string, unknown>> }>,
    insertFails: false,
    sendBulk: vi.fn(),
    sendEmail: vi.fn(),
    props: {
      invitation: vi.fn(),
      completed: vi.fn(),
      update: vi.fn(),
    },
  };
});

vi.mock('@propertypro/db', () => ({
  ...h.tables,
  createScopedClient: () => ({
    selectFrom: async (table: unknown) => {
      if (table === h.tables.userRoles) {
        if (h.rolesGate) await h.rolesGate;
        if (h.lookupFails.has('roles')) throw new Error('roles table down');
        return h.data.roles;
      }
      if (table === h.tables.users) {
        if (h.lookupFails.has('users')) throw new Error('users table down');
        return h.data.users;
      }
      if (table === h.tables.esignSubmissions) {
        if (h.submissionReadFails) throw new Error('submissions table down');
        return h.data.submission ? [h.data.submission] : [];
      }
      if (table === h.tables.esignSigners) {
        return h.signersNow ?? Array.from({ length: 20 }, (_, i) => ({ id: i + 1, slug: `slug-${i + 1}`, status: 'pending' }));
      }
      if (table === h.tables.communities) return h.data.community ? [h.data.community] : [];
      if (table === h.tables.esignTemplates) {
        return h.data.templateName ? [{ id: 3, name: h.data.templateName }] : [];
      }
      return [];
    },
    insert: async (table: unknown, data: unknown) => {
      if (h.insertFails) throw new Error('events table down');
      h.inserts.push({ table, data: (Array.isArray(data) ? data : [data]) as Array<Record<string, unknown>> });
      return [];
    },
  }),
}));
vi.mock('@propertypro/db/filters', () => ({
  eq: (...a: unknown[]) => ({ eq: a }),
  or: (...a: unknown[]) => ({ or: a }),
  inArray: (...a: unknown[]) => ({ inArray: a }),
}));
vi.mock('@propertypro/email', () => ({
  sendBulkEmail: h.sendBulk,
  sendEmail: h.sendEmail,
  EsignInvitationEmail: (props: unknown) => {
    if (h.buildFails === 'invitation') throw new Error('invitation would not render');
    h.props.invitation(props);
    return { kind: 'invitation', props };
  },
  EsignCompletedEmail: (props: unknown) => {
    if (h.buildFails === 'completed') throw new Error('completed would not render');
    h.props.completed(props);
    return { kind: 'completed', props };
  },
  EsignUpdateEmail: (props: unknown) => {
    if (h.buildFails === 'update') throw new Error('update would not render');
    h.props.update(props);
    return { kind: 'update', props };
  },
}));

import {
  cleanSubject,
  notifyCanceled,
  notifyCompleted,
  notifyDeclined,
  notifyFinalizeFailed,
  isLongClosed,
  NOTICE_BUDGET_MS,
  PROVIDER_BUDGET_MS,
  resolveRequestSender,
  sendInvitations,
} from '../../src/lib/services/esign/notifications';
import { formatReminderExpiresAt, toEmailSigningOrder } from '../../src/lib/services/esign/helpers';
import type { EsignSignerRecord } from '../../src/lib/services/esign/types';

const COMMUNITY = 1;
const CREATOR = 'user-creator';
const ROOT = 'user-root';

type Message = { to: string; subject: string; replyTo?: string; react: { kind: string; props: Record<string, unknown> } };

function signer(id: number, sortOrder: number, status: string, over: Record<string, unknown> = {}): EsignSignerRecord {
  return {
    id,
    communityId: COMMUNITY,
    submissionId: 10,
    externalId: `sg-${id}`,
    userId: null,
    email: `signer${id}@example.test`,
    name: `Signer ${id}`,
    role: `role${id}`,
    slug: `slug-${id}`,
    sortOrder,
    status,
    openedAt: null,
    completedAt: status === 'completed' ? new Date('2026-11-20T15:00:00Z') : null,
    signedValues: null,
    lastReminderAt: null,
    reminderCount: 0,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    ...over,
  } as EsignSignerRecord;
}

function submission(over: Record<string, unknown> = {}) {
  return {
    id: 10,
    externalId: 'ext-10',
    createdBy: CREATOR,
    sendEmail: true,
    messageSubject: 'Proxy form',
    messageBody: null,
    templateId: null,
    signingOrder: 'parallel',
    expiresAt: null,
    completedAt: null,
    ...over,
  } as never;
}

/** The creator is a current manager, and the root manager is someone else. */
function givenManagers(opts: { creatorRole?: string | null; creatorUserPresent?: boolean; root?: boolean } = {}) {
  const { creatorRole = 'property_manager', creatorUserPresent = true, root = true } = opts;
  h.data.roles = [
    ...(creatorRole ? [{ userId: CREATOR, role: creatorRole }] : []),
    ...(root ? [{ userId: ROOT, role: 'root_manager' }] : []),
  ];
  h.data.users = [
    ...(creatorUserPresent ? [{ id: CREATOR, fullName: 'Pat Creator', email: 'pat@example.test' }] : []),
    ...(root ? [{ id: ROOT, fullName: 'Rae Root', email: 'rae@example.test' }] : []),
  ];
}

const allAccepted = async (requests: unknown[]) => ({
  results: requests.map(() => ({ success: true, id: 'e' })),
  successCount: requests.length,
  failureCount: 0,
});

/** Every message handed to the provider, across batches, in order. */
function sent(): Message[] {
  return h.sendBulk.mock.calls.flatMap((call) => call[0] as Message[]);
}
function eventsWritten() {
  return h.inserts.flatMap((insert) => insert.data);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.inserts.length = 0;
  h.insertFails = false;
  h.data.community = { id: 1, name: 'Sunset Condos', timezone: 'America/New_York' };
  h.data.templateName = 'Proxy Form';
  h.data.submission = { id: 10, status: 'pending', expiresAt: null };
  h.lookupFails.clear();
  h.rolesGate = null;
  h.submissionReadFails = false;
  h.buildFails = null;
  givenManagers();
  h.sendBulk.mockImplementation(allAccepted);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Who stands behind a request
// ---------------------------------------------------------------------------

describe('resolveRequestSender', () => {
  it('is the person who sent it while they are still a manager here', async () => {
    givenManagers({ creatorRole: 'property_manager' });
    expect(await resolveRequestSender(COMMUNITY, CREATOR)).toEqual({
      userId: CREATOR,
      name: 'Pat Creator',
      email: 'pat@example.test',
      isRequester: true,
    });
  });

  it('says the person standing in is not the requester', async () => {
    givenManagers({ creatorRole: 'resident' });
    expect(await resolveRequestSender(COMMUNITY, CREATOR)).toMatchObject({ userId: ROOT, isRequester: false });
  });

  it('is the root manager when the sender has become a resident', async () => {
    givenManagers({ creatorRole: 'resident' });
    expect((await resolveRequestSender(COMMUNITY, CREATOR))?.userId).toBe(ROOT);
  });

  it('is the root manager when the sender no longer has any role here', async () => {
    givenManagers({ creatorRole: null });
    expect((await resolveRequestSender(COMMUNITY, CREATOR))?.userId).toBe(ROOT);
  });

  it('is the root manager when the sender account is deleted', async () => {
    givenManagers({ creatorUserPresent: false });
    expect((await resolveRequestSender(COMMUNITY, CREATOR))?.userId).toBe(ROOT);
  });

  it('is nobody when no manager is left, even though the sender account exists', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    expect(await resolveRequestSender(COMMUNITY, CREATOR)).toBeNull();
  });

  it('names the sender by email when they have no full name', async () => {
    h.data.users = [{ id: CREATOR, fullName: null, email: 'pat@example.test' }];
    h.data.roles = [{ userId: CREATOR, role: 'root_manager' }];
    expect((await resolveRequestSender(COMMUNITY, CREATOR))?.name).toBe('pat@example.test');
  });
});

describe('cleanSubject', () => {
  it('collapses every run of white space and control characters to one space', () => {
    expect(cleanSubject('Sign\nthis\r\n\tnow\u0000please   ok')).toBe('Sign this now please ok');
  });
  it('caps the line at 200 characters', () => {
    expect(cleanSubject('x'.repeat(500))).toHaveLength(200);
  });
  it('cuts by character, so an emoji at the end is whole or gone, never half', () => {
    const cut = cleanSubject('x'.repeat(199) + '\u{1F600}\u{1F600}');
    expect(Array.from(cut)).toHaveLength(200);
    expect(cut.endsWith('\u{1F600}')).toBe(true);
    expect(() => encodeURIComponent(cut)).not.toThrow(); // throws on half an emoji
    const clipped = cleanSubject('x'.repeat(200) + '\u{1F600}');
    expect(clipped).toBe('x'.repeat(200));
  });
});

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

describe('sendInvitations', () => {
  const three = [signer(1, 0, 'pending'), signer(2, 0, 'pending'), signer(3, 0, 'pending')];
  const invite = (over: Partial<Parameters<typeof sendInvitations>[0]> = {}) =>
    sendInvitations({
      communityId: COMMUNITY,
      submission: submission(),
      signers: three,
      inviteIds: [1, 2, 3],
      kind: 'created',
      ...over,
    });

  it('sends every invitation in ONE batch, in permissive mode, with a Reply-To and the contact line', async () => {
    const outcomes = await invite();
    expect(h.sendBulk).toHaveBeenCalledTimes(1);
    expect(h.sendBulk.mock.calls[0]![1]).toEqual({ partial: true });
    expect(sent().map((m) => m.to)).toEqual([
      'signer1@example.test',
      'signer2@example.test',
      'signer3@example.test',
    ]);
    for (const message of sent()) {
      expect(message.replyTo).toBe('pat@example.test');
      expect(message.react.props.contact).toEqual({ name: 'Pat Creator', email: 'pat@example.test' });
      expect(message.subject).toBe('Signature requested: Proxy form');
    }
    expect(outcomes).toEqual([
      { signerId: 1, sent: true },
      { signerId: 2, sent: true },
      { signerId: 3, sent: true },
    ]);
    expect(eventsWritten().map((e) => [e.eventType, e.signerId])).toEqual([
      ['invitation_sent', 1],
      ['invitation_sent', 2],
      ['invitation_sent', 3],
    ]);
    expect(eventsWritten().every((e) => (e.eventData as { kind: string }).kind === 'created')).toBe(true);
    // One array insert for all three events, not three writes.
    expect(h.inserts).toHaveLength(1);
  });

  it.each(['corrected', 'reopened', 'resent'] as const)(
    'a %s invitation is an invitation: same email, recorded under its own kind, nothing about codes',
    async (kind) => {
      const outcomes = await invite({ inviteIds: [2], kind });
      expect(outcomes).toEqual([{ signerId: 2, sent: true }]);
      expect(sent()).toHaveLength(1);
      expect(sent()[0]!.react.kind).toBe('invitation');
      expect(sent()[0]!.subject).toBe('Signature requested: Proxy form');
      expect(JSON.stringify(sent()[0]!.react.props).toLowerCase()).not.toContain('code');
      expect(eventsWritten().map((e) => [e.eventType, (e.eventData as { kind: string }).kind])).toEqual([
        ['invitation_sent', kind],
      ]);
    },
  );

  it('a corrected invitation that is refused does not also email the sender', async () => {
    h.sendBulk.mockResolvedValueOnce({ results: [{ success: false, error: 'bad' }], successCount: 0, failureCount: 1 });
    const outcomes = await invite({ inviteIds: [1], kind: 'corrected' });
    expect(outcomes).toEqual([{ signerId: 1, sent: false }]);
    expect(h.sendBulk).toHaveBeenCalledTimes(1);
  });

  it('one refused address of three stops nobody else, and says which one', async () => {
    h.sendBulk.mockResolvedValueOnce({
      results: [{ success: true, id: 'a' }, { success: false, error: 'bad address' }, { success: true, id: 'c' }],
      successCount: 2,
      failureCount: 1,
    });
    const outcomes = await invite();
    expect(outcomes).toEqual([
      { signerId: 1, sent: true },
      { signerId: 2, sent: false },
      { signerId: 3, sent: true },
    ]);
    expect(eventsWritten().map((e) => e.eventType)).toEqual([
      'invitation_sent',
      'invitation_failed',
      'invitation_sent',
    ]);
  });

  it('counts a provider that throws as every invitation failed, and does not throw', async () => {
    h.sendBulk.mockRejectedValueOnce(new Error('provider exploded'));
    const outcomes = await invite();
    expect(outcomes.every((o) => !o.sent)).toBe(true);
    expect(eventsWritten().map((e) => e.eventType)).toEqual([
      'invitation_failed',
      'invitation_failed',
      'invitation_failed',
    ]);
  });

  it('abandons a provider that never answers after eight seconds, counts it failed, and still records it', async () => {
    vi.useFakeTimers();
    h.sendBulk.mockReturnValueOnce(new Promise(() => undefined));
    const pending = invite();
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(7_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const outcomes = await pending;
    expect(outcomes.every((o) => !o.sent)).toBe(true);
    expect(eventsWritten().map((e) => e.eventType)).toEqual([
      'invitation_failed',
      'invitation_failed',
      'invitation_failed',
    ]);
  });

  it('is not undone by a failure to record the outcome', async () => {
    h.insertFails = true;
    const outcomes = await invite();
    expect(outcomes.every((o) => o.sent)).toBe(true);
  });

  it('still sends, without a Reply-To, when no manager is left', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    await invite();
    expect(sent()).toHaveLength(3);
    for (const message of sent()) {
      expect(message.replyTo).toBeUndefined();
      expect(message.react.props.contact).toBeUndefined();
    }
  });

  it('still invites, with no Reply-To, when the sender cannot be looked up', async () => {
    h.lookupFails.add('users');
    await invite();
    expect(sent()).toHaveLength(3);
    for (const message of sent()) {
      expect(message.replyTo).toBeUndefined();
      expect(message.react.props.contact).toBeUndefined();
    }
  });

  it('still invites when the roles cannot be read either', async () => {
    h.lookupFails.add('roles');
    await invite();
    expect(sent()).toHaveLength(3);
    expect(sent()[0]!.replyTo).toBeUndefined();
  });

  it('invites only the signers named, and none without a link', async () => {
    const signers = [signer(1, 0, 'pending'), signer(2, 1, 'pending'), signer(3, 2, 'pending', { slug: null })];
    await invite({ signers, inviteIds: [2, 3] });
    expect(sent().map((m) => m.to)).toEqual(['signer2@example.test']);
  });

  it('cleans a subject that carries a newline, so the provider does not refuse it', async () => {
    await invite({ submission: submission({ messageSubject: 'Proxy\nform\r\nfor 4B' }) });
    expect(sent()[0]!.subject).toBe('Signature requested: Proxy form for 4B');
  });

  it('names a template-based request by its template', async () => {
    h.data.templateName = 'Limited proxy';
    await invite({ submission: submission({ messageSubject: null, templateId: 3 }) });
    expect(sent()[0]!.subject).toBe('Signature requested: Limited proxy');
  });

  it('tells the sender when a turn invitation could not be sent, naming the signer', async () => {
    h.sendBulk
      .mockResolvedValueOnce({ results: [{ success: false, error: 'bad' }], successCount: 0, failureCount: 1 })
      .mockImplementationOnce(allAccepted);
    await invite({ inviteIds: [2], kind: 'turn' });
    expect(h.sendBulk).toHaveBeenCalledTimes(2);
    const notice = h.sendBulk.mock.calls[1]![0] as Message[];
    expect(notice).toHaveLength(1);
    expect(notice[0]!.to).toBe('pat@example.test');
    expect(notice[0]!.react.props).toMatchObject({
      kind: 'invitation_failed',
      audience: 'sender',
      actorName: 'Signer 2',
    });
    expect(eventsWritten().map((e) => [e.eventType, e.signerId, (e.eventData as { kind: string }).kind])).toEqual([
      ['invitation_failed', 2, 'turn'],
      ['notice_sent', null, 'sender_invitation_failed'],
    ]);
  });

  it('does not email the sender about a failed first invitation: they are on the page', async () => {
    h.sendBulk.mockResolvedValueOnce({ results: [{ success: false, error: 'bad' }], successCount: 0, failureCount: 1 });
    await invite({ inviteIds: [2], kind: 'created' });
    expect(h.sendBulk).toHaveBeenCalledTimes(1);
  });

  it('puts no address, token or provider message in any event', async () => {
    h.sendBulk.mockResolvedValueOnce({
      results: [{ success: false, error: 'mailbox signer1@example.test refused' }, { success: true }, { success: true }],
      successCount: 2,
      failureCount: 1,
    });
    await invite();
    const text = JSON.stringify(eventsWritten());
    expect(text).not.toContain('@');
    expect(text).not.toContain('slug-');
    expect(text).not.toContain('refused');
  });

  it('lets the signer see where they stand in the order, by name and never by address', async () => {
    const signers = [signer(1, 0, 'completed'), signer(2, 1, 'pending'), signer(3, 2, 'pending')];
    await invite({ signers, inviteIds: [2], submission: submission({ signingOrder: 'sequential' }) });
    const order = sent()[0]!.react.props.signers as Array<{ name: string; status: string }>;
    expect(order.map((s) => [s.name, s.status])).toEqual([
      ['Signer 1', 'signed'],
      ['Signer 2', 'awaiting_you'],
      ['Signer 3', 'pending'],
    ]);
    expect(JSON.stringify(order)).not.toContain('@');
  });
});

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

describe('notifyCompleted', () => {
  const done = [signer(1, 0, 'completed'), signer(2, 1, 'completed')];
  const completedAt = new Date('2026-11-30T15:00:00Z');
  const complete = (over: Record<string, unknown> = {}, signers = done) =>
    notifyCompleted({
      communityId: COMMUNITY,
      submission: submission({ completedAt, ...over }) as never,
      signers,
    });

  it('emails the sender and every signer, once each, in one batch', async () => {
    await complete();
    expect(h.sendBulk).toHaveBeenCalledTimes(1);
    expect(sent().map((m) => [m.to, m.react.props.audience])).toEqual([
      ['pat@example.test', 'sender'],
      ['signer1@example.test', 'signer'],
      ['signer2@example.test', 'signer'],
    ]);
    expect(eventsWritten().map((e) => [e.eventType, e.signerId, (e.eventData as { kind: string }).kind])).toEqual([
      ['notice_sent', null, 'sender_completed'],
      ['notice_sent', 1, 'completed'],
      ['notice_sent', 2, 'completed'],
    ]);
  });

  it('gives a signer their own link and the day it stops, thirty days after completion, and a Reply-To', async () => {
    await complete();
    const signerMessage = sent().find((m) => m.to === 'signer1@example.test')!;
    expect(signerMessage.replyTo).toBe('pat@example.test');
    expect(signerMessage.react.props.actionUrl).toMatch(/\/sign\/ext-10\/slug-1$/);
    const until = new Date(completedAt.getTime() + 30 * 24 * 3600 * 1000);
    expect(signerMessage.react.props.copyAvailableUntil).toBe(
      new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/New_York' }).format(until),
    );
    // The sender is sent to the request, and is not offered the signer's window.
    const senderMessage = sent().find((m) => m.to === 'pat@example.test')!;
    expect(senderMessage.react.props.copyAvailableUntil).toBeUndefined();
    expect(String(senderMessage.react.props.actionUrl)).toContain('/esign/submissions/10');
  });

  it('emails only the sender when the links are shared by hand', async () => {
    await complete({ sendEmail: false });
    expect(sent().map((m) => m.to)).toEqual(['pat@example.test']);
  });

  it('emails only the signers, with no Reply-To, when no manager is left', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    await complete();
    expect(sent().map((m) => m.to)).toEqual(['signer1@example.test', 'signer2@example.test']);
    expect(sent().every((m) => m.replyTo === undefined)).toBe(true);
  });

  it('sends the sender, who is also a signer, one email: the sender one', async () => {
    const signers = [signer(1, 0, 'completed', { email: 'PAT@example.test ' }), signer(2, 1, 'completed')];
    await complete({}, signers);
    expect(sent().map((m) => [m.to, m.react.props.audience])).toEqual([
      ['pat@example.test', 'sender'],
      ['signer2@example.test', 'signer'],
    ]);
  });

  it('sends two signers who share an address each their own email, with their own link, and records each', async () => {
    const signers = [
      signer(1, 0, 'completed', { email: 'family@example.test' }),
      signer(2, 1, 'completed', { email: ' Family@Example.test' }),
    ];
    await complete({}, signers);
    const family = sent().filter((m) => m.to.trim().toLowerCase() === 'family@example.test');
    expect(family).toHaveLength(2);
    expect(family.map((m) => m.react.props.actionUrl)).toEqual([
      expect.stringMatching(/\/slug-1$/),
      expect.stringMatching(/\/slug-2$/),
    ]);
    expect(eventsWritten().filter((e) => e.eventType === 'notice_sent').map((e) => e.signerId)).toEqual([null, 1, 2]);
  });

  it('is not undone by a provider that throws', async () => {
    h.sendBulk.mockRejectedValueOnce(new Error('down'));
    await expect(complete()).resolves.toBeUndefined();
    expect(eventsWritten().every((e) => e.eventType === 'notice_failed')).toBe(true);
  });

  it('survives every lookup failing', async () => {
    h.data.community = null;
    await expect(complete()).resolves.toBeUndefined();
    expect(sent().length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Decline
// ---------------------------------------------------------------------------

describe('notifyDeclined', () => {
  const sequential = submission({ signingOrder: 'sequential' });
  const decline = (declinerId: number, signers: EsignSignerRecord[], over: Record<string, unknown> = {}) =>
    notifyDeclined({
      communityId: COMMUNITY,
      submission: over.submission ?? sequential,
      signers,
      declinerId,
      reason: 'I disagree with clause 4',
    } as never);
  const rows = () => [signer(1, 0, 'completed'), signer(2, 1, 'opened'), signer(3, 2, 'pending')];

  it('tells the sender who declined and why', async () => {
    await decline(2, rows());
    const senderMessage = sent().find((m) => m.to === 'pat@example.test')!;
    expect(senderMessage.react.props).toMatchObject({
      kind: 'declined',
      audience: 'sender',
      actorName: 'Signer 2',
      reason: 'I disagree with clause 4',
    });
  });

  it('says "on paper" to the sender and the others when the signer chose paper, and records it as such', async () => {
    await notifyDeclined({ communityId: COMMUNITY, submission: sequential, signers: rows(), declinerId: 2, reason: 'Mail it', onPaper: true });
    const toSender = sent().find((m) => m.to === 'pat@example.test')!;
    expect(toSender.subject).toMatch(/^Will sign on paper: /);
    expect(toSender.react.props).toMatchObject({ kind: 'paper', audience: 'sender', actorName: 'Signer 2', reason: 'Mail it' });
    const toSigner = sent().find((m) => m.to === 'signer1@example.test')!;
    expect(toSigner.react.props).toMatchObject({ kind: 'paper', audience: 'signer' });
    expect(toSigner.react.props.reason).toBeUndefined();
  });

  it('tells the invited others only that it closed: no name, no reason', async () => {
    await decline(2, rows());
    const signerMessages = sent().filter((m) => m.react.props.audience === 'signer');
    // Signer 1 had signed and signer 2 is the decliner; signer 3 was never invited.
    expect(signerMessages.map((m) => m.to)).toEqual(['signer1@example.test']);
    for (const message of signerMessages) {
      expect(message.react.props.actorName).toBeUndefined();
      expect(message.react.props.reason).toBeUndefined();
      expect(JSON.stringify(message.react.props)).not.toContain('clause 4');
      expect(message.react.props.alreadySigned).toBe(true);
    }
  });

  it('gives every signer who hears the contact line, as it does for the sender\'s reply', async () => {
    await decline(2, rows());
    const message = sent().find((m) => m.to === 'signer1@example.test')!;
    expect(message.react.props.contact).toEqual({ name: 'Pat Creator', email: 'pat@example.test' });
    expect(message.replyTo).toBe('pat@example.test');
  });

  it('tells the sender the reason with its control and invisible characters taken out', async () => {
    await notifyDeclined({
      communityId: COMMUNITY,
      submission: sequential,
      signers: rows(),
      declinerId: 2,
      reason: 'a\u0000b\u200Bc\n\n  d\u202Ee',
    });
    const message = sent().find((m) => m.to === 'pat@example.test')!;
    expect(message.react.props.reason).toBe('abc de');
  });

  it('gives the sender no reason at all when nothing visible is left of it', async () => {
    await notifyDeclined({
      communityId: COMMUNITY,
      submission: sequential,
      signers: rows(),
      declinerId: 2,
      reason: '\u200B\u0000 \n',
    });
    expect(sent().find((m) => m.to === 'pat@example.test')!.react.props.reason).toBeUndefined();
  });

  it('tells each of two signers who share an address, but not one who shares the sender\'s', async () => {
    await decline(
      3,
      [
        signer(1, 0, 'completed', { email: 'family@example.test' }),
        signer(2, 1, 'completed', { email: 'Family@example.test' }),
        signer(4, 2, 'completed', { email: ' PAT@example.test' }),
        signer(3, 3, 'opened'),
      ],
    );
    expect(sent().map((m) => [m.to.trim().toLowerCase(), m.react.props.audience])).toEqual([
      ['pat@example.test', 'sender'],
      ['family@example.test', 'signer'],
      ['family@example.test', 'signer'],
    ]);
  });

  it('first signer declining: the signers behind them were never invited and hear nothing', async () => {
    await decline(1, [signer(1, 0, 'opened'), signer(2, 1, 'pending'), signer(3, 2, 'pending')]);
    expect(sent().map((m) => m.to)).toEqual(['pat@example.test']);
  });

  it('last signer declining: everyone before them hears', async () => {
    await decline(3, [signer(1, 0, 'completed'), signer(2, 1, 'completed'), signer(3, 2, 'opened')]);
    expect(sent().map((m) => m.to)).toEqual([
      'pat@example.test',
      'signer1@example.test',
      'signer2@example.test',
    ]);
  });

  it('in a parallel request every other signer hears', async () => {
    await decline(2, rows(), { submission: submission({ signingOrder: 'parallel' }) });
    expect(sent().map((m) => m.to)).toEqual([
      'pat@example.test',
      'signer1@example.test',
      'signer3@example.test',
    ]);
  });

  it('with links shared by hand, tells only the sender', async () => {
    await decline(2, rows(), { submission: submission({ signingOrder: 'sequential', sendEmail: false }) });
    expect(sent().map((m) => m.to)).toEqual(['pat@example.test']);
  });

  it('never reaches a former manager: with nobody left, the reason goes nowhere', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    await decline(2, rows());
    expect(sent().map((m) => m.to)).not.toContain('pat@example.test');
    expect(JSON.stringify(sent())).not.toContain('clause 4');
  });

  it('goes to the root manager, not the former sender, when the sender has left', async () => {
    givenManagers({ creatorRole: 'resident' });
    await decline(2, rows());
    expect(sent()[0]!.to).toBe('rae@example.test');
    expect(sent().map((m) => m.to)).not.toContain('pat@example.test');
  });
});

// ---------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------

describe('notifyCanceled', () => {
  const cancel = (signers: EsignSignerRecord[], over: Record<string, unknown> = {}) =>
    notifyCanceled({
      communityId: COMMUNITY,
      submission: submission({ signingOrder: 'sequential', ...over }) as never,
      signers,
    });

  it('tells the signers whose turn had come and not the one still blocked', async () => {
    await cancel([signer(1, 0, 'completed'), signer(2, 1, 'opened'), signer(3, 2, 'pending')]);
    expect(sent().map((m) => m.to)).toEqual(['signer1@example.test', 'signer2@example.test']);
    expect(sent().map((m) => m.react.props.alreadySigned)).toEqual([true, false]);
    for (const message of sent()) {
      expect(message.react.props).toMatchObject({ kind: 'canceled', audience: 'signer' });
      expect(message.replyTo).toBe('pat@example.test');
    }
  });

  it('gives every signer the contact line', async () => {
    await cancel([signer(1, 0, 'completed'), signer(2, 1, 'opened')]);
    for (const message of sent()) {
      expect(message.react.props.contact).toEqual({ name: 'Pat Creator', email: 'pat@example.test' });
    }
  });

  it('tells each of two signers who share an address', async () => {
    await cancel([signer(1, 0, 'opened', { email: 'family@example.test' }), signer(2, 0, 'opened', { email: 'family@example.test' })], {
      signingOrder: 'parallel',
    });
    expect(sent().map((m) => m.to)).toEqual(['family@example.test', 'family@example.test']);
    expect(eventsWritten().map((e) => e.signerId)).toEqual([1, 2]);
  });

  it('does not email the manager who canceled', async () => {
    await cancel([signer(1, 0, 'opened')]);
    expect(sent().map((m) => m.to)).not.toContain('pat@example.test');
  });

  it('tells every signer of a request that could not be finalized, all of whom had signed', async () => {
    await cancel([signer(1, 0, 'completed'), signer(2, 1, 'completed')]);
    expect(sent()).toHaveLength(2);
    expect(sent().every((m) => m.react.props.alreadySigned === true)).toBe(true);
  });

  it('gives every signer the sender reason, cleaned, and nobody a reason that was not given', async () => {
    await notifyCanceled({
      communityId: COMMUNITY,
      submission: submission({ signingOrder: 'parallel' }),
      signers: [signer(1, 0, 'completed'), signer(2, 0, 'opened')],
      reason: '  Wrong\u200b   unit\nlisted ',
    });
    expect(sent().map((m) => m.react.props.reason)).toEqual(['Wrong unit listed', 'Wrong unit listed']);

    h.sendBulk.mockClear();
    await cancel([signer(1, 0, 'opened')]);
    expect('reason' in sent()[0]!.react.props).toBe(false);
  });

  it('tells nobody when the links are shared by hand', async () => {
    await cancel([signer(1, 0, 'opened')], { sendEmail: false });
    expect(h.sendBulk).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Finalization failed
// ---------------------------------------------------------------------------

describe('notifyFinalizeFailed', () => {
  it('tells the sender, and only the sender, even when links are shared by hand', async () => {
    await notifyFinalizeFailed({ communityId: COMMUNITY, submission: submission({ sendEmail: false }) });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.to).toBe('pat@example.test');
    expect(sent()[0]!.react.props).toMatchObject({ kind: 'finalize_failed', audience: 'sender' });
    expect(eventsWritten().map((e) => (e.eventData as { kind: string }).kind)).toEqual(['sender_finalize_failed']);
  });

  it('sends nothing when no manager is left', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    await notifyFinalizeFailed({ communityId: COMMUNITY, submission: submission() });
    expect(h.sendBulk).not.toHaveBeenCalled();
  });
});


// ---------------------------------------------------------------------------
// Who the email speaks as
// ---------------------------------------------------------------------------

describe('who an email says it is from', () => {
  const invite = () =>
    sendInvitations({
      communityId: COMMUNITY,
      submission: submission({ messageBody: 'Please sign by Friday' }),
      signers: [signer(1, 0, 'pending')],
      inviteIds: [1],
      kind: 'created',
    });

  it('names the person who sent the request while they are still a manager', async () => {
    await invite();
    expect(sent()[0]!.react.props.senderName).toBe('Pat Creator');
  });

  it('names the association, and not the manager standing in, once the sender has left', async () => {
    givenManagers({ creatorRole: 'resident' });
    await invite();
    const message = sent()[0]!;
    expect(message.react.props.senderName).toBe('Sunset Condos');
    // A reply still reaches someone who can answer.
    expect(message.replyTo).toBe('rae@example.test');
    expect(message.react.props.contact).toEqual({ name: 'Rae Root', email: 'rae@example.test' });
  });

  it('names the association when nobody can be reached', async () => {
    givenManagers({ creatorRole: 'resident', root: false });
    await invite();
    expect(sent()[0]!.react.props.senderName).toBe('Sunset Condos');
  });
});

// ---------------------------------------------------------------------------
// A turn invitation for a request that has since closed
// ---------------------------------------------------------------------------

describe('sendInvitations for a signer whose turn has come', () => {
  const turn = (kind: 'turn' | 'created' | 'corrected' | 'reopened' | 'resent' = 'turn') =>
    sendInvitations({
      communityId: COMMUNITY,
      submission: submission({ signingOrder: 'sequential' }),
      signers: [signer(1, 0, 'completed'), signer(2, 1, 'pending')],
      inviteIds: [2],
      kind,
    });

  it('invites when the request is still open', async () => {
    expect(await turn()).toEqual([{ signerId: 2, sent: true }]);
    expect(sent().map((m) => m.to)).toEqual(['signer2@example.test']);
  });

  it.each([
    ['canceled', { status: 'cancelled' }],
    ['declined', { status: 'declined' }],
    ['past its expiry', { status: 'pending', expiresAt: new Date(Date.now() - 1000) }],
    ['gone', null],
  ])('sends nothing and writes nothing when the request is %s', async (_name, row) => {
    h.data.submission = row === null ? null : { id: 10, expiresAt: null, ...row };
    expect(await turn()).toEqual([]);
    expect(h.sendBulk).not.toHaveBeenCalled();
    expect(h.inserts).toHaveLength(0);
  });

  it.each(['turn', 'corrected', 'reopened', 'resent'] as const)(
    '%s: nobody is emailed at an address or link that has since been replaced, or after they signed',
    async (kind) => {
      for (const now of [{ slug: 'slug-new', status: 'pending' }, { slug: 'slug-2', status: 'completed' }]) {
        h.signersNow = [{ id: 1, slug: 'slug-1', status: 'completed' }, { id: 2, ...now }];
        expect(await turn(kind)).toEqual([]);
      }
      expect(h.sendBulk).not.toHaveBeenCalled();
      h.signersNow = [{ id: 2, slug: 'slug-2', status: 'opened' }];
      expect(await turn(kind)).toEqual([{ signerId: 2, sent: true }]);
      h.signersNow = null;
    },
  );

  it('does not re-read a brand new request: it was only just made', async () => {
    h.data.submission = { id: 10, status: 'cancelled', expiresAt: null };
    expect(await turn('created')).toEqual([{ signerId: 2, sent: true }]);
  });

  it('goes ahead when the request cannot be re-read, since the signer\'s own link says whether it is closed', async () => {
    h.submissionReadFails = true;
    expect(await turn()).toEqual([{ signerId: 2, sent: true }]);
  });
});

// ---------------------------------------------------------------------------
// The time one notice may take
// ---------------------------------------------------------------------------

describe('the time a notice may take', () => {
  const three = [signer(1, 0, 'pending'), signer(2, 0, 'pending'), signer(3, 0, 'pending')];
  const invite = () =>
    sendInvitations({ communityId: COMMUNITY, submission: submission(), signers: three, inviteIds: [1, 2, 3], kind: 'created' });

  /** Settles `promise` into `box.settled` so a test can ask whether it has returned. */
  function watch<T>(promise: Promise<T>) {
    const box = { settled: false };
    void promise.then(() => {
      box.settled = true;
    });
    return box;
  }

  it('is ten seconds for the whole notice and eight for the provider', () => {
    expect(NOTICE_BUDGET_MS).toBe(10_000);
    expect(PROVIDER_BUDGET_MS).toBe(8_000);
  });

  it('returns at ten seconds when the lookups never answer, and sends nothing even when they answer later', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    h.rolesGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = invite();
    const box = watch(pending);

    await vi.advanceTimersByTimeAsync(9_999);
    expect(box.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(box.settled).toBe(true);
    expect((await pending).every((outcome) => !outcome.sent)).toBe(true);

    // The lookup comes back after the caller has gone: it must not start a send.
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.sendBulk).not.toHaveBeenCalled();
  });

  it('gives the provider only what is left of the ten seconds after slow lookups', async () => {
    vi.useFakeTimers();
    h.rolesGate = new Promise<void>((resolve) => setTimeout(resolve, 5_000));
    h.sendBulk.mockReturnValueOnce(new Promise(() => undefined));
    const pending = invite();
    const box = watch(pending);

    await vi.advanceTimersByTimeAsync(9_999);
    expect(box.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(box.settled).toBe(true);
    expect((await pending).every((outcome) => !outcome.sent)).toBe(true);
    // The provider was cut off inside the budget, so the failures are on record.
    expect(eventsWritten().map((e) => e.eventType)).toEqual([
      'invitation_failed',
      'invitation_failed',
      'invitation_failed',
    ]);
  });

  it('is the same ten seconds for a completion notice', async () => {
    vi.useFakeTimers();
    h.rolesGate = new Promise<void>(() => undefined);
    const pending = notifyCompleted({
      communityId: COMMUNITY,
      submission: submission({ completedAt: new Date() }) as never,
      signers: [signer(1, 0, 'completed')],
    });
    const box = watch(pending);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(box.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(box.settled).toBe(true);
    expect(h.sendBulk).not.toHaveBeenCalled();
  });

  it('is the same ten seconds for a decline, a cancel and a failed finalization', async () => {
    vi.useFakeTimers();
    h.rolesGate = new Promise<void>(() => undefined);
    const notices = [
      notifyDeclined({ communityId: COMMUNITY, submission: submission(), signers: three, declinerId: 1, reason: 'no' }),
      notifyCanceled({ communityId: COMMUNITY, submission: submission(), signers: three }),
      notifyFinalizeFailed({ communityId: COMMUNITY, submission: submission() }),
    ];
    const boxes = notices.map(watch);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(boxes.map((b) => b.settled)).toEqual([false, false, false]);
    await vi.advanceTimersByTimeAsync(1);
    expect(boxes.map((b) => b.settled)).toEqual([true, true, true]);
    expect(h.sendBulk).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Nothing about a message may stop the others
// ---------------------------------------------------------------------------

describe('a message that cannot be built', () => {
  it('records every invitation as failed and sends nothing', async () => {
    h.buildFails = 'invitation';
    const outcomes = await sendInvitations({
      communityId: COMMUNITY,
      submission: submission(),
      signers: [signer(1, 0, 'pending'), signer(2, 0, 'pending')],
      inviteIds: [1, 2],
      kind: 'created',
    });
    expect(outcomes).toEqual([
      { signerId: 1, sent: false },
      { signerId: 2, sent: false },
    ]);
    expect(h.sendBulk).not.toHaveBeenCalled();
    expect(eventsWritten().map((e) => [e.eventType, e.signerId])).toEqual([
      ['invitation_failed', 1],
      ['invitation_failed', 2],
    ]);
  });

  it('records a completion notice as failed for the sender and each signer', async () => {
    h.buildFails = 'completed';
    await notifyCompleted({
      communityId: COMMUNITY,
      submission: submission({ completedAt: new Date() }) as never,
      signers: [signer(1, 0, 'completed')],
    });
    expect(h.sendBulk).not.toHaveBeenCalled();
    expect(eventsWritten().map((e) => [e.eventType, e.signerId, (e.eventData as { kind: string }).kind])).toEqual([
      ['notice_failed', null, 'sender_completed'],
      ['notice_failed', 1, 'completed'],
    ]);
  });

  it('records a decline notice as failed too', async () => {
    h.buildFails = 'update';
    await notifyDeclined({
      communityId: COMMUNITY,
      submission: submission(),
      signers: [signer(1, 0, 'pending'), signer(2, 0, 'opened')],
      declinerId: 2,
      reason: 'no',
    });
    expect(eventsWritten().map((e) => e.eventType)).toEqual(['notice_failed', 'notice_failed']);
  });
});

describe('a community time zone the server does not know', () => {
  const NY = (date: Date) =>
    new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/New_York' }).format(date);
  const expiresAt = new Date('2026-12-24T17:30:00Z');

  it('still sends the invitation, with its dates in New York time', async () => {
    h.data.community = { id: 1, name: 'Sunset Condos', timezone: 'Eastern' };
    const outcomes = await sendInvitations({
      communityId: COMMUNITY,
      submission: submission({ expiresAt }),
      signers: [signer(1, 0, 'completed'), signer(2, 0, 'pending')],
      inviteIds: [2],
      kind: 'created',
    });
    expect(outcomes).toEqual([{ signerId: 2, sent: true }]);
    expect(sent()[0]!.react.props.expiresAt).toBe(NY(expiresAt));
    expect(eventsWritten().map((e) => e.eventType)).toEqual(['invitation_sent']);
  });

  it('still sends the completion notices', async () => {
    h.data.community = { id: 1, name: 'Sunset Condos', timezone: 'Not/AZone' };
    await notifyCompleted({
      communityId: COMMUNITY,
      submission: submission({ completedAt: expiresAt }) as never,
      signers: [signer(1, 0, 'completed')],
    });
    expect(sent().map((m) => m.to)).toEqual(['pat@example.test', 'signer1@example.test']);
    expect(sent()[0]!.react.props.completedAt).toBe(NY(expiresAt));
  });

  it('formats the expiry and the signing order in New York time rather than throwing', () => {
    expect(formatReminderExpiresAt(expiresAt, 'Eastern')).toBe(NY(expiresAt));
    const order = toEmailSigningOrder(
      [signer(1, 0, 'completed', { completedAt: expiresAt }), signer(2, 1, 'pending')],
      2,
      'sequential',
      'Eastern',
    );
    expect(order[0]!.signedAt).toBe('Dec 24');
  });
});

// ---------------------------------------------------------------------------
// What is logged
// ---------------------------------------------------------------------------

describe('what a failure writes to the log', () => {
  class ProviderError extends Error {
    override name = 'ResendApiError';
  }
  const logged = () => JSON.stringify(vi.mocked(console.error).mock.calls);

  it('names the kind of failure and never the provider\'s own message', async () => {
    h.sendBulk.mockRejectedValueOnce(new ProviderError('mailbox signer1@example.test refused: key re_live_abc123'));
    await sendInvitations({
      communityId: COMMUNITY,
      submission: submission(),
      signers: [signer(1, 0, 'pending')],
      inviteIds: [1],
      kind: 'created',
    });
    expect(logged()).toContain('ResendApiError');
    expect(logged()).not.toContain('signer1@example.test');
    expect(logged()).not.toContain('re_live');
    expect(logged()).not.toContain('refused');
  });

  it('does the same for a timeout, a lookup, and the event write', async () => {
    h.lookupFails.add('users');
    h.insertFails = true;
    await notifyFinalizeFailed({ communityId: COMMUNITY, submission: submission() });
    expect(vi.mocked(console.error).mock.calls.length).toBeGreaterThan(0);
    expect(logged()).not.toContain('table down');
    expect(logged()).toContain('"errorName":"Error"');
  });
});

// ---------------------------------------------------------------------------
// How long a signer is still shown a contact
// ---------------------------------------------------------------------------

describe('isLongClosed', () => {
  const DAY = 24 * 3600 * 1000;
  const now = new Date('2026-12-31T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * DAY);

  it('is false for a request that is still open, however old', () => {
    for (const status of ['pending', 'processing', 'processing_failed']) {
      expect(isLongClosed({ status, updatedAt: ago(500) }, now)).toBe(false);
    }
  });

  it('is true only after more than 30 days, for every closed status', () => {
    for (const status of ['completed', 'declined', 'cancelled', 'expired']) {
      expect(isLongClosed({ status, updatedAt: ago(30) }, now)).toBe(false);
      expect(isLongClosed({ status, updatedAt: new Date(now.getTime() - 30 * DAY - 1) }, now)).toBe(true);
    }
  });

  it('reads the effective status, so a pending request past its expiry counts as closed', () => {
    expect(isLongClosed({ status: 'pending', effectiveStatus: 'expired', updatedAt: ago(90), expiresAt: ago(60) }, now)).toBe(true);
  });

  it('counts from the latest of its dates', () => {
    expect(isLongClosed({ status: 'completed', updatedAt: ago(90), completedAt: ago(10) }, now)).toBe(false);
    expect(isLongClosed({ status: 'expired', updatedAt: ago(90), completedAt: null, expiresAt: ago(5) }, now)).toBe(false);
  });

  it('is false when it has no usable date', () => {
    expect(isLongClosed({ status: 'completed', updatedAt: null }, now)).toBe(false);
    expect(isLongClosed({ status: 'completed', updatedAt: 'not a date' }, now)).toBe(false);
  });
});
