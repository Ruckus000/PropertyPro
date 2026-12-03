/**
 * Who a signature request tells, against a real database.
 *
 * Nothing is replaced but what the sanctioned setup already replaces: storage is
 * the in-memory bucket, and the email package runs unconfigured, so every
 * message lands in `testInbox` exactly as it would have been handed to the
 * provider. Who was invited and told is read from the request's own events and
 * from that inbox. The races that decide "exactly once" are real transactions
 * on real row locks.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { testInbox, clearTestInbox } from '@propertypro/email';
import {
  initTestKit,
  seedCommunities,
  seedUsers,
  teardownTestKit,
  requireCommunity,
  requireUser,
  getDescribeDb,
  requireDatabaseUrlInCI,
  type TestKitState,
  AUDIT_LOG_MAINTENANCE_LOCK_KEY,
  AUDIT_LOG_MAINTENANCE_LOCK_NAMESPACE,
} from './helpers/multi-tenant-test-kit';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import { MULTI_TENANT_USERS } from '../fixtures/multi-tenant-users';
import { putStorageObject } from './providers/test-storage-provider';
import { solidPngDataUrl } from '../esign/helpers/solid-png';
import {
  cancelSubmission,
  createSignedCopyLink,
  createSubmission,
  declineSigning,
  finalizeSubmission,
  findReplayedSubmission,
  getSignedCopyInfo,
  getSignerContext,
  submitSignature,
} from '@/lib/services/esign-service';
import { ESIGN_CONSENT_VERSION } from '@propertypro/shared';

requireDatabaseUrlInCI('esign-notifications');

const describeDb = getDescribeDb();

const PNG = solidPngDataUrl(40, 10, [0, 0, 0]);
const SOURCE_PATH = 'communities/test/notify.pdf';
const META = { ipAddress: '203.0.113.1', userAgent: 'notify-test' };

describeDb('esign notifications', () => {
  let state: TestKitState;
  let communityId: number;
  let otherCommunityId: number;
  let creatorId: string;
  let rootId: string;
  let otherUserId: string;
  let sourcePdf: Uint8Array;
  let counter = 0;

  const emailOf = (key: 'camA' | 'actorA' | 'actorB') => {
    const user = requireUser(state, key);
    return `${user.fixture.emailPrefix}+${state.runSuffix}@example.com`;
  };

  /** A request of `sortOrders.length` signers; signer i signs field `sig-i`. */
  async function send(
    sortOrders: number[],
    opts: {
      signingOrder?: 'parallel' | 'sequential';
      sendEmail?: boolean;
      requestKey?: string;
      userId?: string;
      community?: number;
      subject?: string;
      expiresAt?: string;
    } = {},
  ) {
    counter += 1;
    const tag = `${state.runSuffix}-${counter}`;
    const roles = sortOrders.map((_, i) => `role${i}`);
    const result = await createSubmission(opts.community ?? communityId, opts.userId ?? creatorId, {
      document: {
        name: `Notify ${tag}`,
        sourceDocumentPath: SOURCE_PATH,
        fieldsSchema: {
          version: 1,
          signerRoles: roles,
          fields: roles.map((role, i) => ({
            id: `sig-${i}`,
            type: 'signature' as const,
            signerRole: role,
            page: 0,
            x: 10,
            y: 10 + i * 10,
            width: 20,
            height: 5,
            required: true,
          })),
        },
      },
      signers: sortOrders.map((sortOrder, i) => ({
        email: `s${i}-${tag}@example.test`,
        name: `Signer ${i}`,
        role: roles[i]!,
        sortOrder,
      })),
      signingOrder: opts.signingOrder ?? 'sequential',
      sendEmail: opts.sendEmail ?? true,
      requestKey: opts.requestKey,
      messageSubject: opts.subject,
      expiresAt: opts.expiresAt,
    });
    const byId = new Map(result.signers.map((s) => [s.id, s]));
    const signers = [...result.signers].sort((a, b) => a.id - b.id);
    return { ...result, signers, byId, title: `Notify ${tag}` };
  }

  type Sent = Awaited<ReturnType<typeof send>>;
  const sign = (sent: Sent, i: number) =>
    submitSignature(
      sent.signers[i]!.slug as string,
      {
        signedValues: { k: { fieldId: `sig-${i}`, type: 'signature', value: PNG, signedAt: new Date().toISOString() } },
        consentGiven: true,
      consentVersion: ESIGN_CONSENT_VERSION,
      },
      META.ipAddress,
      META.userAgent,
      sent.submission.externalId,
    );
  const decline = (sent: Sent, i: number, reason = 'Not for me') =>
    declineSigning(sent.signers[i]!.slug as string, reason, sent.submission.externalId, META);

  async function events(sent: Sent) {
    const { esignEvents } = state.dbModule;
    const rows = await state.db.select().from(esignEvents).where(eq(esignEvents.submissionId, sent.submission.id));
    return rows.sort((a, b) => a.id - b.id);
  }
  const kinds = (rows: Awaited<ReturnType<typeof events>>, type: string) =>
    rows.filter((row) => row.eventType === type).map((row) => (row.eventData as { kind?: string } | null)?.kind);

  /** Messages in the inbox about this request, by subject prefix. */
  const mailAbout = (sent: Sent, prefix?: string) =>
    testInbox.filter(
      (message) => message.subject.endsWith(sent.title) && (prefix ? message.subject.startsWith(prefix) : true),
    );
  const recipients = (messages: typeof testInbox) =>
    messages.map((message) => (Array.isArray(message.to) ? message.to.join(',') : message.to)).sort();

  /** Every string in a rendered email element, so a test can read what it says. */
  function textOf(node: unknown): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join(' ');
    if (node && typeof node === 'object' && 'props' in node) {
      return Object.values((node as { props: Record<string, unknown> }).props).map(textOf).join(' ');
    }
    if (node && typeof node === 'object') return Object.values(node).map(textOf).join(' ');
    return '';
  }

  /** The first prop of this name anywhere in a rendered email element: the part of the message a test wants to read alone. */
  function findProp(node: unknown, name: string): unknown {
    if (!node || typeof node !== 'object') return undefined;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findProp(child, name);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    const props = (node as { props?: Record<string, unknown> }).props;
    if (!props) return undefined;
    if (name in props) return props[name];
    for (const value of Object.values(props)) {
      const found = findProp(value, name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  async function setRole(userId: string, role: string) {
    await state.sqlClient`update user_roles set role = ${role}::user_role_v2, designation = null where user_id = ${userId} and community_id = ${communityId}`;
  }
  async function resetRoles() {
    await setRole(creatorId, 'property_manager');
    await setRole(rootId, 'root_manager');
  }

  beforeAll(async () => {
    state = await initTestKit();
    await seedCommunities(state, MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA' || c.key === 'communityB'));
    communityId = requireCommunity(state, 'communityA').id;
    otherCommunityId = requireCommunity(state, 'communityB').id;
    await seedUsers(state, MULTI_TENANT_USERS.filter((u) => ['camA', 'actorA', 'actorB'].includes(u.key)));
    creatorId = requireUser(state, 'camA').id;
    rootId = requireUser(state, 'actorA').id;
    otherUserId = requireUser(state, 'actorB').id;
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    sourcePdf = await doc.save();
  });

  afterAll(async () => {
    if (state) await teardownTestKit(state);
  });

  beforeEach(async () => {
    putStorageObject('documents', SOURCE_PATH, sourcePdf);
    clearTestInbox();
    await resetRoles();
  });

  // -------------------------------------------------------------------------
  // The whole life of a sequential request
  // -------------------------------------------------------------------------

  it('invites the first signer only, each next signer when it is their turn, and tells everyone at the end', async () => {
    const sent = await send([0, 1, 2]);
    expect(sent.replayed).toBe(false);
    expect(sent.delivery).toEqual({ requested: true, sent: 1, waiting: 2, failed: [] });
    expect(recipients(mailAbout(sent, 'Signature requested'))).toEqual([sent.signers[0]!.email]);

    await sign(sent, 0);
    expect(recipients(mailAbout(sent, 'Signature requested'))).toEqual(
      [sent.signers[0]!.email, sent.signers[1]!.email].sort(),
    );
    await sign(sent, 1);
    expect(mailAbout(sent, 'Signature requested')).toHaveLength(3);

    // Nobody has been told it is finished yet.
    expect(mailAbout(sent, 'Signed by everyone')).toHaveLength(0);
    await sign(sent, 2);

    const done = mailAbout(sent, 'Signed by everyone');
    expect(recipients(done)).toEqual(
      [emailOf('camA'), ...sent.signers.map((s) => s.email)].sort(),
    );

    const rows = await events(sent);
    expect(kinds(rows, 'invitation_sent')).toEqual(['created', 'turn', 'turn']);
    expect(kinds(rows, 'notice_sent').sort()).toEqual(['completed', 'completed', 'completed', 'sender_completed']);
    expect(rows.filter((row) => row.eventType.endsWith('_failed') && row.eventType !== 'submission_processing_failed')).toEqual([]);
  });

  it('puts no address, link or token in any event it records', async () => {
    const sent = await send([0, 1]);
    await sign(sent, 0);
    await sign(sent, 1);
    const text = JSON.stringify((await events(sent)).filter((row) => /^(invitation|notice)_/.test(row.eventType)));
    expect(text).not.toContain('@');
    expect(text).not.toContain(sent.signers[0]!.slug as string);
    expect(text).not.toContain('http');
  });

  it('says in the email who a reply reaches, and signs the invitation with that person', async () => {
    const sent = await send([0]);
    const invitation = mailAbout(sent, 'Signature requested')[0]!;
    const text = textOf(invitation.react);
    expect(text).toContain(emailOf('camA'));
  });

  it('speaks as the association, not as the manager standing in, once the person who sent it has left', async () => {
    const name = ((await state.sqlClient`select name from communities where id = ${communityId}`) as unknown as Array<{ name: string }>)[0]!.name;
    const rootName = ((await state.sqlClient`select full_name from users where id = ${rootId}`) as unknown as Array<{ full_name: string }>)[0]!.full_name;
    const creatorName = ((await state.sqlClient`select full_name from users where id = ${creatorId}`) as unknown as Array<{ full_name: string }>)[0]!.full_name;
    const sent = await send([0, 1], { sendEmail: true });
    await setRole(creatorId, 'resident');
    clearTestInbox();
    await sign(sent, 0);
    const invitation = mailAbout(sent, 'Signature requested')[0]!;
    const text = textOf(invitation.react);
    const lede = textOf(findProp(invitation.react, 'lede'));
    expect(lede).toContain(name);
    expect(lede).not.toContain(rootName);
    expect(lede).not.toContain(creatorName);
    expect(text).not.toContain(`${name} from ${name}`);
    // A reply still reaches someone who can answer.
    expect(text).toContain(emailOf('actorA'));
    expect(text).not.toContain(emailOf('camA'));
  });

  // -------------------------------------------------------------------------
  // Exactly once, under a real race
  // -------------------------------------------------------------------------

  it('invites the person behind two signers who finish at the same moment exactly once', async () => {
    for (let round = 0; round < 12; round++) {
      clearTestInbox();
      const sent = await send([0, 0, 1]);
      expect(recipients(mailAbout(sent, 'Signature requested'))).toEqual(
        [sent.signers[0]!.email, sent.signers[1]!.email].sort(),
      );

      const results = await Promise.allSettled([sign(sent, 0), sign(sent, 1)]);
      expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);

      const behind = sent.signers[2]!;
      expect(mailAbout(sent, 'Signature requested').filter((m) => m.to === behind.email)).toHaveLength(1);
      const rows = (await events(sent)).filter(
        (row) => row.eventType === 'invitation_sent' && row.signerId === behind.id,
      );
      expect(rows).toHaveLength(1);
      expect((rows[0]!.eventData as { kind: string }).kind).toBe('turn');
    }
  }, 120_000);

  // -------------------------------------------------------------------------
  // One press of Send
  // -------------------------------------------------------------------------

  it('makes one request and one set of emails from two presses with the same key, even at the same moment', async () => {
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([
      send([0, 1], { requestKey: key, signingOrder: 'parallel' }),
      send([0, 1], { requestKey: key, signingOrder: 'parallel' }),
    ]);
    expect(a.submission.id).toBe(b.submission.id);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    const replay = a.replayed ? a : b;
    expect(replay.delivery).toBeNull();

    const { esignSigners, esignSubmissions } = state.dbModule;
    const submissions = await state.db.select().from(esignSubmissions).where(eq(esignSubmissions.externalId, a.submission.externalId));
    expect(submissions).toHaveLength(1);
    expect(await state.db.select().from(esignSigners).where(eq(esignSigners.submissionId, a.submission.id))).toHaveLength(2);

    const rows = await events(a);
    expect(rows.filter((row) => row.eventType === 'created')).toHaveLength(1);
    expect(rows.filter((row) => row.eventType === 'invitation_sent')).toHaveLength(2);
    // The press that made the request carries its name; the other only repeated it.
    const original = a.replayed ? b : a;
    expect(mailAbout(original, 'Signature requested')).toHaveLength(2);
  });

  it('answers a later press with the same request and sends nothing more', async () => {
    const key = crypto.randomUUID();
    const first = await send([0], { requestKey: key });
    const inboxBefore = testInbox.length;
    const again = await send([0], { requestKey: key });
    expect(again.submission.id).toBe(first.submission.id);
    expect(again.replayed).toBe(true);
    expect(testInbox).toHaveLength(inboxBefore);
    expect((await events(first)).filter((row) => row.eventType === 'created')).toHaveLength(1);
  });

  it('gives another person and another community the same key and their own request', async () => {
    const key = crypto.randomUUID();
    const mine = await send([0], { requestKey: key });
    const theirs = await send([0], { requestKey: key, userId: otherUserId, community: otherCommunityId });
    const sameCommunityOtherPerson = await send([0], { requestKey: key, userId: rootId });
    expect(new Set([mine.submission.id, theirs.submission.id, sameCommunityOtherPerson.submission.id]).size).toBe(3);
    expect(theirs.replayed).toBe(false);
    expect(sameCommunityOtherPerson.replayed).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Decline and cancel
  // -------------------------------------------------------------------------

  it('on a decline by the middle signer: the sender hears who and why, the invited others only that it closed', async () => {
    const sent = await send([0, 1, 2]);
    await sign(sent, 0);
    await decline(sent, 1, 'I will not sign clause 4');

    const mail = mailAbout(sent, 'Declined');
    expect(recipients(mail)).toEqual([emailOf('camA'), sent.signers[0]!.email].sort());
    const toSender = mail.find((m) => m.to === emailOf('camA'))!;
    expect(textOf(toSender.react)).toContain('Signer 1');
    expect(textOf(toSender.react)).toContain('I will not sign clause 4');
    const toSigner = mail.find((m) => m.to === sent.signers[0]!.email)!;
    expect(textOf(toSigner.react)).not.toContain('I will not sign clause 4');
    expect(textOf(toSigner.react)).not.toContain('Signer 1');
    // The signer behind them was never invited, so is not told of a request they never saw.
    expect(mail.map((m) => m.to)).not.toContain(sent.signers[2]!.email);
  });

  it('on a decline by the first signer, only the sender hears', async () => {
    const sent = await send([0, 1]);
    await decline(sent, 0);
    expect(recipients(mailAbout(sent, 'Declined'))).toEqual([emailOf('camA')]);
  });

  it('on a decline by the last signer, everyone before them hears', async () => {
    const sent = await send([0, 1, 2]);
    await sign(sent, 0);
    await sign(sent, 1);
    await decline(sent, 2);
    expect(recipients(mailAbout(sent, 'Declined'))).toEqual(
      [emailOf('camA'), sent.signers[0]!.email, sent.signers[1]!.email].sort(),
    );
  });

  it('on a cancel with one signer still blocked, tells the invited ones and not the blocked one', async () => {
    const sent = await send([0, 1, 2]);
    await sign(sent, 0);
    await cancelSubmission(communityId, creatorId, sent.submission.id);
    expect(recipients(mailAbout(sent, 'Canceled'))).toEqual([sent.signers[0]!.email, sent.signers[1]!.email].sort());
    expect(mailAbout(sent, 'Canceled').map((m) => m.to)).not.toContain(sent.signers[2]!.email);
    // The person who canceled is not emailed about it.
    expect(mailAbout(sent, 'Canceled').map((m) => m.to)).not.toContain(emailOf('camA'));
    expect(kinds(await events(sent), 'notice_sent').sort()).toEqual(['canceled', 'canceled']);
  });

  // -------------------------------------------------------------------------
  // Links shared by hand
  // -------------------------------------------------------------------------

  it('with sendEmail off: no signer is emailed at any step, and the sender still hears of the end', async () => {
    const sent = await send([0, 1], { sendEmail: false });
    expect(sent.delivery).toEqual({ requested: false, sent: 0, waiting: 0, failed: [] });
    await sign(sent, 0);
    await sign(sent, 1);
    expect(recipients(mailAbout(sent))).toEqual([emailOf('camA')]);
    expect(kinds(await events(sent), 'invitation_sent')).toEqual([]);

    const declined = await send([0, 1], { sendEmail: false });
    await decline(declined, 0);
    expect(recipients(mailAbout(declined))).toEqual([emailOf('camA')]);

    const canceled = await send([0, 1], { sendEmail: false });
    await cancelSubmission(communityId, creatorId, canceled.submission.id);
    expect(mailAbout(canceled)).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Who is the sender
  // -------------------------------------------------------------------------

  it('sends decline reasons to the current root manager, never to a former manager', async () => {
    const sent = await send([0, 1]);
    await setRole(creatorId, 'resident');
    await decline(sent, 0, 'private reason');
    expect(recipients(mailAbout(sent, 'Declined'))).toEqual([emailOf('actorA')]);
    // Nothing sent after they left, in any message, carries their address or the reason to them.
    expect(textOf(mailAbout(sent, 'Declined').map((m) => m.react))).not.toContain(emailOf('camA'));
  });

  it('sends no sender email, and no Reply-To line, when no manager is left', async () => {
    const sent = await send([0]);
    await setRole(creatorId, 'resident');
    await setRole(rootId, 'resident');
    clearTestInbox();
    await sign(sent, 0);
    const done = mailAbout(sent, 'Signed by everyone');
    expect(recipients(done)).toEqual([sent.signers[0]!.email]);
    expect(textOf(done[0]!.react)).not.toContain('Reply to this email');
  });

  it('sends the sender, who is also a signer, one completion email', async () => {
    const sent = await send([0, 1]);
    const { esignSigners } = state.dbModule;
    await state.db.update(esignSigners).set({ email: emailOf('camA').toUpperCase() }).where(eq(esignSigners.id, sent.signers[0]!.id));
    await sign(sent, 0);
    await sign(sent, 1);
    const done = mailAbout(sent, 'Signed by everyone');
    expect(done.map((m) => String(m.to).toLowerCase()).filter((to) => to === emailOf('camA').toLowerCase())).toHaveLength(1);
    expect(done).toHaveLength(2);
  });

  it('sends two signers who share an address each their own completion email, and each is recorded as told', async () => {
    const sent = await send([0, 0], { signingOrder: 'parallel' });
    const { esignSigners } = state.dbModule;
    await state.db.update(esignSigners).set({ email: 'shared@example.test' }).where(eq(esignSigners.submissionId, sent.submission.id));
    await sign(sent, 0);
    await sign(sent, 1);
    const toShared = mailAbout(sent, 'Signed by everyone').filter((m) => m.to === 'shared@example.test');
    expect(toShared).toHaveLength(2);
    // Each carries its own link.
    const texts = toShared.map((m) => textOf(m.react));
    const [first, second] = sent.signers.map((signer) => signer.slug as string);
    expect(texts.filter((text) => text.includes(first!) && !text.includes(second!))).toHaveLength(1);
    expect(texts.filter((text) => text.includes(second!) && !text.includes(first!))).toHaveLength(1);
    for (const signer of sent.signers) {
      const context = await getSignerContext(signer.slug as string, sent.submission.externalId);
      expect((await getSignedCopyInfo(context)).emailed).toBe(true);
    }
  });

  // -------------------------------------------------------------------------
  // When the signed copy cannot be made
  // -------------------------------------------------------------------------

  it('tells the sender once when finalizing fails right after a signature, and tells no signer it is complete', async () => {
    const sent = await send([0]);
    putStorageObject('documents', SOURCE_PATH, new Uint8Array([1, 2, 3])); // not a PDF
    clearTestInbox();
    const result = await sign(sent, 0);
    expect(result.submissionStatus).toBe('processing_failed');
    expect(recipients(mailAbout(sent, 'Signed copy not ready'))).toEqual([emailOf('camA')]);
    expect(mailAbout(sent, 'Signed by everyone')).toHaveLength(0);
    expect(kinds(await events(sent), 'notice_sent')).toEqual(['sender_finalize_failed']);
  });

  it('tells no one when the manager retries and it fails again, and everyone when the retry succeeds', async () => {
    const sent = await send([0, 1], { signingOrder: 'parallel' });
    putStorageObject('documents', SOURCE_PATH, new Uint8Array([1, 2, 3]));
    await sign(sent, 0);
    await sign(sent, 1);
    clearTestInbox();

    const failed = await finalizeSubmission(communityId, sent.submission.id, { userId: creatorId });
    expect(failed.status).toBe('processing_failed');
    expect(testInbox.filter((m) => m.subject.endsWith(sent.title))).toHaveLength(0);

    putStorageObject('documents', SOURCE_PATH, sourcePdf);
    const fixed = await finalizeSubmission(communityId, sent.submission.id, { userId: creatorId });
    expect(fixed.status).toBe('completed');
    expect(recipients(mailAbout(sent, 'Signed by everyone'))).toEqual(
      [emailOf('camA'), ...sent.signers.map((s) => s.email)].sort(),
    );
  });

  it('tells nobody a second time when a finished request is finalized again', async () => {
    const sent = await send([0]);
    await sign(sent, 0);
    const inboxBefore = testInbox.length;
    await expect(finalizeSubmission(communityId, sent.submission.id, { userId: creatorId })).rejects.toMatchObject({
      statusCode: 422,
    });
    expect(testInbox).toHaveLength(inboxBefore);
  });

  it('cancels a request whose signed copy failed, and tells all its signers', async () => {
    const sent = await send([0, 1], { signingOrder: 'parallel' });
    putStorageObject('documents', SOURCE_PATH, new Uint8Array([1, 2, 3]));
    await sign(sent, 0);
    await sign(sent, 1);
    clearTestInbox();
    await cancelSubmission(communityId, creatorId, sent.submission.id);
    expect(recipients(mailAbout(sent, 'Canceled'))).toEqual(sent.signers.map((s) => s.email).sort());
  });

  // -------------------------------------------------------------------------
  // A signer's own copy
  // -------------------------------------------------------------------------

  it('lets a signer download from their own link after completion, and nobody else or at any other time', async () => {
    const sent = await send([0, 1], { signingOrder: 'parallel' });
    const slugOf = (i: number) => sent.signers[i]!.slug as string;
    const ext = sent.submission.externalId;

    // Before anyone has signed, and while the request is open.
    await expect(createSignedCopyLink(slugOf(0), ext, META)).rejects.toMatchObject({ statusCode: 422 });
    await sign(sent, 0);
    await expect(createSignedCopyLink(slugOf(0), ext, META)).rejects.toMatchObject({
      statusCode: 422,
      message: expect.stringContaining('not ready yet'),
    });
    await sign(sent, 1);

    const link = await createSignedCopyLink(slugOf(0), ext, META);
    expect(link.downloadUrl).toEqual(expect.any(String));
    const recorded = (await events(sent)).filter((row) => row.eventType === 'signed_copy_downloaded');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ signerId: sent.signers[0]!.id, ipAddress: META.ipAddress, userAgent: META.userAgent });

    // A link that belongs to another request.
    const other = await send([0]);
    await expect(createSignedCopyLink(slugOf(0), other.submission.externalId, META)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses the signed copy on day 31 and gives it on day 29, counted from completion', async () => {
    const sent = await send([0]);
    await sign(sent, 0);
    const { esignSubmissions } = state.dbModule;
    const daysAgo = (days: number, extraMs = 0) => new Date(Date.now() - days * 24 * 3600 * 1000 + extraMs);

    await state.db.update(esignSubmissions).set({ completedAt: daysAgo(30, 60_000) }).where(eq(esignSubmissions.id, sent.submission.id));
    await expect(createSignedCopyLink(sent.signers[0]!.slug as string, sent.submission.externalId, META)).resolves.toHaveProperty('downloadUrl');

    await state.db.update(esignSubmissions).set({ completedAt: daysAgo(30, -60_000) }).where(eq(esignSubmissions.id, sent.submission.id));
    await expect(createSignedCopyLink(sent.signers[0]!.slug as string, sent.submission.externalId, META)).rejects.toMatchObject({
      statusCode: 422,
      message: expect.stringContaining('no longer downloads'),
    });
  });

  it('refuses the signed copy for a declined or canceled request, even to a signer who had signed', async () => {
    const declined = await send([0, 1], { signingOrder: 'parallel' });
    await sign(declined, 0);
    await decline(declined, 1);
    await expect(createSignedCopyLink(declined.signers[0]!.slug as string, declined.submission.externalId, META)).rejects.toMatchObject({ statusCode: 422 });

    const canceled = await send([0, 1], { signingOrder: 'parallel' });
    await sign(canceled, 0);
    await cancelSubmission(communityId, creatorId, canceled.submission.id);
    await expect(createSignedCopyLink(canceled.signers[0]!.slug as string, canceled.submission.externalId, META)).rejects.toMatchObject({ statusCode: 422 });
  });
  // -------------------------------------------------------------------------
  // Nothing is written after the commit but email
  // -------------------------------------------------------------------------

  /** Make the audit insert for ONE named record fail, the way a real outage would, then put the database back. */
  async function withAuditFailing(condition: string, run: () => Promise<unknown>) {
    await state.sqlClient.unsafe(
      `create or replace function pp_test_audit_down() returns trigger language plpgsql as $$ begin if ${condition} then raise exception 'audit down'; end if; return new; end $$`,
    );
    await state.sqlClient.unsafe(
      'create trigger pp_test_audit_down before insert on compliance_audit_log for each row execute function pp_test_audit_down()',
    );
    try {
      return await run();
    } finally {
      await state.sqlClient.unsafe('drop trigger if exists pp_test_audit_down on compliance_audit_log');
      await state.sqlClient.unsafe('drop function if exists pp_test_audit_down()');
    }
  }

  it('makes no request, no signers and no email when the audit row for a send cannot be written', async () => {
    const subject = `AUDIT-DOWN-${crypto.randomUUID()}`;
    clearTestInbox();
    await withAuditFailing(
      `new.action = 'esign_submission_created' and new.new_values->>'messageSubject' = '${subject}'`,
      async () => {
        await expect(send([0, 1], { subject, signingOrder: 'parallel' })).rejects.toThrow();
      },
    );
    const rows = await state.sqlClient`select id from esign_submissions where message_subject = ${subject}`;
    expect(rows).toHaveLength(0);
    expect(testInbox.filter((message) => message.subject.includes(subject))).toHaveLength(0);
  });

  it('leaves a request open, and tells nobody it was canceled, when the audit row for the cancel cannot be written', async () => {
    const sent = await send([0, 1], { signingOrder: 'parallel' });
    clearTestInbox();
    await withAuditFailing(
      `new.action = 'esign_submission_cancelled' and new.resource_id = '${sent.submission.id}'`,
      async () => {
        await expect(cancelSubmission(communityId, creatorId, sent.submission.id)).rejects.toThrow();
      },
    );
    const [row] = await state.sqlClient`select status from esign_submissions where id = ${sent.submission.id}`;
    expect(row!.status).toBe('pending');
    expect((await events(sent)).map((e) => e.eventType)).not.toContain('cancelled');
    expect(mailAbout(sent, 'Canceled')).toHaveLength(0);
    // And it can still be canceled once the audit log is back.
    await cancelSubmission(communityId, creatorId, sent.submission.id);
    expect(mailAbout(sent, 'Canceled')).toHaveLength(2);
  });

  it('answers a repeated key whose request has since been removed with a plain 409, not a database error', async () => {
    const key = crypto.randomUUID();
    const sent = await send([0], { requestKey: key });
    await state.sqlClient`update esign_submissions set deleted_at = now() where id = ${sent.submission.id}`;
    const error = await send([0], { requestKey: key }).catch((e) => e);
    expect(error).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(String(error.message)).not.toMatch(/violates|constraint|drizzle/i);
    await expect(findReplayedSubmission(communityId, creatorId, key)).resolves.toBeNull();
  });

  it('finds, for the route, the request an earlier press made, and nobody else\'s', async () => {
    const key = crypto.randomUUID();
    const sent = await send([0, 1], { requestKey: key });
    const found = await findReplayedSubmission(communityId, creatorId, key);
    expect(found?.submission.id).toBe(sent.submission.id);
    expect(found?.signers).toHaveLength(2);
    await expect(findReplayedSubmission(communityId, rootId, key)).resolves.toBeNull();
    await expect(findReplayedSubmission(otherCommunityId, creatorId, key)).resolves.toBeNull();
  });

  // -------------------------------------------------------------------------
  // What a hostile or odd input can and cannot do
  // -------------------------------------------------------------------------

  it('keeps at most 300 characters of a signer\'s user agent, however long the header was', async () => {
    const sent = await send([0]);
    await submitSignature(
      sent.signers[0]!.slug as string,
      {
        signedValues: { k: { fieldId: 'sig-0', type: 'signature', value: PNG, signedAt: new Date().toISOString() } },
        consentGiven: true,
      consentVersion: ESIGN_CONSENT_VERSION,
      },
      META.ipAddress,
      'u'.repeat(8000),
      sent.submission.externalId,
    );
    const lengths = (await events(sent))
      .filter((row) => row.eventType === 'signer_completed')
      .map((row) => row.userAgent?.length);
    expect(lengths).toEqual([300]);
  });

  it('declines on a reason with a NUL in it, and stores and emails the reason without it', async () => {
    const sent = await send([0]);
    clearTestInbox();
    await expect(decline(sent, 0, 'not\u0000 for​ me')).resolves.toEqual({ success: true });
    const row = (await events(sent)).find((e) => e.eventType === 'declined')!;
    expect(row.eventData).toEqual({ reason: 'not for me' });
    const message = mailAbout(sent, 'Declined').find((m) => m.to === emailOf('camA'))!;
    expect(textOf(message.react)).toContain('not for me');
  });

  it('still emails and records everything when the community\'s time zone is not one the server knows', async () => {
    const timezone = ((await state.sqlClient`select timezone from communities where id = ${communityId}`) as unknown as Array<{ timezone: string }>)[0]!.timezone;
    await state.sqlClient`update communities set timezone = 'Eastern' where id = ${communityId}`;
    try {
      const sent = await send([0], { expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString() });
      expect(sent.delivery).toEqual({ requested: true, sent: 1, waiting: 0, failed: [] });
      expect(kinds(await events(sent), 'invitation_sent')).toEqual(['created']);
      await sign(sent, 0);
      expect(mailAbout(sent, 'Signed by everyone').length).toBeGreaterThan(0);
    } finally {
      await state.sqlClient`update communities set timezone = ${timezone} where id = ${communityId}`;
    }
  });

  // -------------------------------------------------------------------------
  // A mail problem cannot hold a signature up
  // -------------------------------------------------------------------------

  it('answers within twelve seconds, and still completes the request, while the table the sender is read from is locked', async () => {
    const sent = await send([0]);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = state.sqlClient.begin(async (transaction) => {
      const tx = transaction as unknown as typeof state.sqlClient;
      // Every teardown cascades into user_roles after locking the audit log, so
      // keep them out while this lock is held (see the kit's lock constants).
      await tx`select pg_advisory_xact_lock(${AUDIT_LOG_MAINTENANCE_LOCK_NAMESPACE}, ${AUDIT_LOG_MAINTENANCE_LOCK_KEY})`;
      await tx`lock table user_roles in access exclusive mode`;
      locked();
      await held;
    });
    await lockTaken;
    // Another test file's teardown starting now, as one did in CI: it must wait
    // for the lock without first locking the audit log that finishing writes to.
    const otherWorkerTeardown = state.sqlClient.begin(async (transaction) => {
      const tx = transaction as unknown as typeof state.sqlClient;
      await tx`select pg_advisory_xact_lock(${AUDIT_LOG_MAINTENANCE_LOCK_NAMESPACE}, ${AUDIT_LOG_MAINTENANCE_LOCK_KEY})`;
      // The lock a teardown's trigger override takes, without overriding anything.
      await tx`lock table compliance_audit_log in share row exclusive mode`;
      await tx`delete from user_roles where false`;
    });
    clearTestInbox();
    // If the notice were not bounded, nothing would ever let go of the lock.
    const watchdog = setTimeout(release, 15_000);

    let elapsedMs = 0;
    let result: Awaited<ReturnType<typeof sign>>;
    try {
      const startedAt = Date.now();
      result = await sign(sent, 0);
      elapsedMs = Date.now() - startedAt;
    } finally {
      clearTimeout(watchdog);
      release();
      await holder;
      await otherWorkerTeardown;
    }

    // The lock really did hold the notice up for its whole budget, and no longer.
    expect(elapsedMs).toBeGreaterThanOrEqual(9_900);
    expect(elapsedMs).toBeLessThan(12_000);
    expect(result.submissionStatus).toBe('completed');
    const [row] = await state.sqlClient`select status, signed_document_path from esign_submissions where id = ${sent.submission.id}`;
    expect(row).toMatchObject({ status: 'completed' });
    expect(row!.signed_document_path).toBeTruthy();

    // The lookup that was waiting comes back after the caller has gone: it sends nothing.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(mailAbout(sent, 'Signed by everyone')).toHaveLength(0);
  }, 40_000);

  // -------------------------------------------------------------------------
  // The copy, in the cases that are easy to get wrong
  // -------------------------------------------------------------------------

  it('is one download, with one record, however many times the same link is asked within five minutes', async () => {
    const sent = await send([0]);
    await sign(sent, 0);
    const meta = { ipAddress: META.ipAddress, userAgent: 'u'.repeat(8000) };
    for (let i = 0; i < 20; i++) {
      await createSignedCopyLink(sent.signers[0]!.slug as string, sent.submission.externalId, meta);
    }
    const recorded = (await events(sent)).filter((row) => row.eventType === 'signed_copy_downloaded');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.userAgent).toHaveLength(300);

    // Five minutes and a little later it is a new download. The history is
    // append-only (0109), so aging a row is done with triggers off, in this
    // transaction only.
    await state.sqlClient.begin(async (transaction) => {
      const tx = transaction as unknown as typeof state.sqlClient;
      await tx`set local session_replication_role = replica`;
      await tx`update esign_events set created_at = now() - interval '301 seconds' where submission_id = ${sent.submission.id} and event_type = 'signed_copy_downloaded'`;
    });
    await createSignedCopyLink(sent.signers[0]!.slug as string, sent.submission.externalId, meta);
    expect((await events(sent)).filter((row) => row.eventType === 'signed_copy_downloaded')).toHaveLength(2);
  });

  it('tells a signer whose request passed its expiry with everyone signed that the copy is coming, not that it is gone', async () => {
    const sent = await send([0, 1], { signingOrder: 'parallel' });
    await sign(sent, 0);
    await sign(sent, 1);
    await state.sqlClient`update esign_submissions set status = 'pending', completed_at = null, signed_document_path = null, expires_at = now() - interval '1 day' where id = ${sent.submission.id}`;
    const slug = sent.signers[0]!.slug as string;

    const context = await getSignerContext(slug, sent.submission.externalId);
    expect(context.unsignedCount).toBe(0);
    expect((await getSignedCopyInfo(context)).state).toBe('pending');
    await expect(createSignedCopyLink(slug, sent.submission.externalId, META)).rejects.toMatchObject({
      message: expect.stringContaining('not ready yet'),
    });

    // With someone still to sign, the same request has simply expired.
    await state.sqlClient`update esign_signers set status = 'opened', completed_at = null where id = ${sent.signers[1]!.id}`;
    const other = await getSignerContext(slug, sent.submission.externalId);
    expect(other.unsignedCount).toBe(1);
    expect((await getSignedCopyInfo(other)).state).toBe('none');
    await expect(createSignedCopyLink(slug, sent.submission.externalId, META)).rejects.toMatchObject({
      message: expect.stringContaining('expired before everyone signed'),
    });
  });

  it('does not tell a signer who signed that their document "cannot be signed" when the association has been deleted', async () => {
    const sent = await send([0]);
    await sign(sent, 0);
    await state.sqlClient`update communities set deleted_at = now() where id = ${communityId}`;
    try {
      const error = await createSignedCopyLink(sent.signers[0]!.slug as string, sent.submission.externalId, META).catch((e) => e);
      expect(error).toMatchObject({ statusCode: 422 });
      expect(error.message).toMatch(/no longer active/);
      expect(error.message).not.toMatch(/cannot be signed/);
    } finally {
      await state.sqlClient`update communities set deleted_at = null where id = ${communityId}`;
    }
  });
});
