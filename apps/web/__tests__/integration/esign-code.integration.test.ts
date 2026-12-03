/**
 * The emailed code against a real database: the row lock is what makes "15
 * guesses, ever" true when they arrive together, and what decides a race
 * between a correction, a waiver, or turning the code on, and a signature.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import type { Sql } from 'postgres';
import { clearTestInbox, testInbox } from '@propertypro/email';
import {
  initTestKit, seedCommunities, seedUsers, teardownTestKit, requireCommunity, requireUser,
  getDescribeDb, requireDatabaseUrlInCI, type TestKitState,
} from './helpers/multi-tenant-test-kit';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import { MULTI_TENANT_USERS } from '../fixtures/multi-tenant-users';
import { putStorageObject } from './providers/test-storage-provider';
import { solidPngDataUrl } from '../esign/helpers/solid-png';
import {
  correctSigner, createSubmission, enterSigningCode, getSignerContext, requestSigningCode,
  resendCode, revealLink, setCodeRequired, submitSignature, waiveCode,
} from '@/lib/services/esign-service';
import { ESIGN_CONSENT_VERSION } from '@propertypro/shared';

requireDatabaseUrlInCI('esign-code');
const describeDb = getDescribeDb();
const PNG = solidPngDataUrl(40, 10, [0, 0, 0]);
const meta = { ipAddress: '203.0.113.1', userAgent: 'code-test' };

describeDb('esign emailed code', () => {
  let state: TestKitState;
  let communityId: number;
  let otherId: number;
  let managerId: string;
  let pdf: Uint8Array;
  let path: string;

  beforeAll(async () => {
    state = await initTestKit();
    await seedCommunities(state, MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA' || c.key === 'communityB'));
    communityId = requireCommunity(state, 'communityA').id;
    otherId = requireCommunity(state, 'communityB').id;
    await seedUsers(state, MULTI_TENANT_USERS.filter((u) => u.key === 'camA'));
    managerId = requireUser(state, 'camA').id;
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    pdf = await doc.save();
    path = `communities/${communityId}/esign-templates/code-test.pdf`;
  });
  afterAll(async () => { if (state) await teardownTestKit(state); });
  beforeEach(() => { putStorageObject('documents', path, pdf); clearTestInbox(); });

  async function send(requireCode: boolean) {
    const created = await createSubmission(communityId, managerId, {
      document: {
        name: 'Balcony agreement', sourceDocumentPath: path,
        fieldsSchema: { version: 1, signerRoles: ['owner'], fields: [
          { id: 'sig', type: 'signature', signerRole: 'owner', page: 0, x: 10, y: 10, width: 20, height: 5, required: true },
        ] },
      },
      signers: [{ email: 'Ann@Example.test', name: 'Ann', role: 'owner', sortOrder: 0 }],
      signingOrder: 'parallel', sendEmail: true, requireCode,
    });
    const id = created.submission.id;
    const row = async () =>
      (await state.db.select().from(state.dbModule.esignSigners).where(eq(state.dbModule.esignSigners.submissionId, id)))[0]!;
    const events = async () =>
      (await state.db.select().from(state.dbModule.esignEvents).where(eq(state.dbModule.esignEvents.submissionId, id))).map((e) => e.eventType);
    const first = await row();
    return { id, signerId: first.id, ext: created.submission.externalId, slug: first.slug!, row, events };
  }
  type Sent = Awaited<ReturnType<typeof send>>;
  const codeFromInbox = () => {
    const message = testInbox.filter((m) => m.subject.startsWith('Your code')).at(-1)!;
    const props = (message.react as unknown as { props: { code?: string; children?: unknown } });
    return JSON.stringify(props).match(/"code":"(\d{6})"/)![1]!;
  };
  const ask = async (r: Sent) => { await requestSigningCode(r.slug, r.ext, meta); return codeFromInbox(); };
  const sign = (r: Sent, token?: string) =>
    submitSignature(r.slug, { signedValues: { k: { fieldId: 'sig', type: 'signature', value: PNG, signedAt: new Date().toISOString() } }, consentGiven: true, consentVersion: ESIGN_CONSENT_VERSION }, '203.0.113.1', 'code-test', r.ext, token);

  it('a link alone opens nothing; the code from the mailbox does, and the signature says so', async () => {
    const r = await send(true);
    expect((await getSignerContext(r.slug, r.ext)).locked).toBe(true);
    await expect(sign(r)).rejects.toMatchObject({ code: 'ESIGN_CODE_REQUIRED' });
    const code = await ask(r);
    expect(testInbox.at(-1)!.to).toBe('ann@example.test');
    const { token } = await enterSigningCode(r.slug, r.ext, code, meta);
    expect((await sign(r, token)).success).toBe(true);
    expect((await r.row()).status).toBe('completed');
    const { esignEvents } = state.dbModule;
    const rows = await state.db.select().from(esignEvents).where(eq(esignEvents.submissionId, r.id));
    expect(rows.find((e) => e.eventType === 'signer_completed')!.eventData).toMatchObject({ identifiedBy: 'emailed_code' });
  });

  it('thirty wrong guesses at once spend five tries, not thirty, and the right code is then dead', async () => {
    const r = await send(true);
    const code = await ask(r);
    const wrong = code === '000000' ? '000001' : '000000';
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => enterSigningCode(r.slug, r.ext, wrong, meta)));
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect((await r.row()).codeFailures).toBe(5);
    expect((await r.events()).filter((type) => type === 'code_failed')).toHaveLength(5);
    await expect(enterSigningCode(r.slug, r.ext, code, meta)).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
  });

  it('the right code entered by two browsers at once lets in exactly one', async () => {
    const r = await send(true);
    const code = await ask(r);
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => enterSigningCode(r.slug, r.ext, code, meta)));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('ten requests at once send one email', async () => {
    const r = await send(true);
    clearTestInbox();
    await Promise.allSettled(Array.from({ length: 10 }, () => requestSigningCode(r.slug, r.ext, meta)));
    expect(testInbox).toHaveLength(1);
    expect((await r.row()).codeSends).toBe(1);
  });

  it('correcting the address kills the link, the code and the open browser, and nobody at the old address is emailed', async () => {
    const r = await send(true);
    const { token } = await enterSigningCode(r.slug, r.ext, await ask(r), meta);
    clearTestInbox();
    await correctSigner(communityId, managerId, r.id, r.signerId, { email: 'Bea@Example.test' });
    const fresh = await r.row();
    expect(fresh).toMatchObject({ email: 'bea@example.test', status: 'pending', accessTokenHash: null, codeHash: null });
    expect(fresh.slug).not.toBe(r.slug);
    await expect(sign(r, token)).rejects.toThrow('does not work');
    expect(testInbox.map((message) => message.to)).toEqual(['bea@example.test']);
  });

  it('a correction and a signature at the same moment: one of them happened, never both', async () => {
    for (let round = 0; round < 6; round++) {
      const r = await send(false);
      const [signed, corrected] = await Promise.allSettled([
        sign(r),
        correctSigner(communityId, managerId, r.id, r.signerId, { email: `new${round}@example.test` }),
      ]);
      expect([signed, corrected].filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      const fresh = await r.row();
      if (signed.status === 'fulfilled') expect(fresh).toMatchObject({ status: 'completed', email: 'ann@example.test' });
      else expect(fresh).toMatchObject({ status: 'pending', signedValues: null });
    }
  });

  it('turning the code on mid-signing stops a browser that had not entered one; letting the person through frees it', async () => {
    const r = await send(false);
    await setCodeRequired(communityId, managerId, r.id, true);
    await expect(sign(r)).rejects.toMatchObject({ code: 'ESIGN_CODE_REQUIRED' });
    await waiveCode(communityId, managerId, r.id, r.signerId, true, 'Cannot read email');
    expect((await sign(r)).success).toBe(true);
    expect(await r.events()).toEqual(expect.arrayContaining(['code_required', 'code_waived', 'signer_completed']));
  });

  it("a manager's resend reopens a locked-out signer, and the manager never sees the code", async () => {
    const r = await send(true);
    await state.db.update(state.dbModule.esignSigners).set({ codeFailures: 15 }).where(eq(state.dbModule.esignSigners.id, r.signerId));
    await expect(requestSigningCode(r.slug, r.ext, meta)).rejects.toMatchObject({ code: 'ESIGN_CODE_LOCKED' });
    const answer = await resendCode(communityId, managerId, r.id, r.signerId);
    const code = codeFromInbox();
    expect(JSON.stringify(answer)).not.toContain(code);
    await enterSigningCode(r.slug, r.ext, code, meta);
  });

  it('a link is handed to a manager only with its record', async () => {
    const r = await send(false);
    const { url } = await revealLink(communityId, managerId, r.id, r.signerId);
    expect(url).toContain(r.slug);
    expect(await r.events()).toContain('link_revealed');
  });

  it('another community reaches none of it', async () => {
    const r = await send(true);
    // A community that exists, so a refusal is the tenant boundary and not a missing row.
    for (const act of [
      () => revealLink(otherId, managerId, r.id, r.signerId),
      () => waiveCode(otherId, managerId, r.id, r.signerId, true),
      () => setCodeRequired(otherId, managerId, r.id, false),
      () => correctSigner(otherId, managerId, r.id, r.signerId, { email: 'x@example.test' }),
    ]) await expect(act()).rejects.toThrow();
    expect((await r.row()).codeWaivedAt).toBeNull();
  });

  it('entering a code while a manager corrects, waives or reveals never deadlocks', async () => {
    for (let round = 0; round < 12; round++) {
      const r = await send(true);
      const code = await ask(r);
      const wrong = code === '000000' ? '000001' : '000000';
      const results = await Promise.allSettled([
        enterSigningCode(r.slug, r.ext, wrong, meta),
        revealLink(communityId, managerId, r.id, r.signerId),
        getSignerContext(r.slug, r.ext, { markOpened: meta }),
        enterSigningCode(r.slug, r.ext, wrong, meta),
        waiveCode(communityId, managerId, r.id, r.signerId, true),
        correctSigner(communityId, managerId, r.id, r.signerId, { name: `Ann ${round}` }),
      ]);
      const reasons = results.flatMap((x) => (x.status === 'rejected' ? [x.reason as { code?: string; cause?: { code?: string } }] : []));
      expect(reasons.filter((e) => e.code === '40P01' || e.cause?.code === '40P01')).toEqual([]);
      expect(results[1]!.status).toBe('fulfilled');
      expect(results[5]!.status).toBe('fulfilled');
    }
  });

  it('holds, when a signer is writing their event as a manager takes the request', async () => {
    // The exact interleaving that deadlocks under FOR UPDATE: the signer's row is
    // held by one connection, which then writes an event naming the request.
    const r = await send(true);
    let revealed: Promise<unknown> = Promise.resolve();
    await state.sqlClient.begin(async (connection) => {
      // `TransactionSql` loses its call signature through `Omit`; it is the same tag function.
      const tx = connection as unknown as Sql;
      await tx`select 1 from esign_signers where id = ${r.signerId} for no key update`;
      const [{ pid }] = (await tx`select pg_backend_pid() as pid`) as unknown as [{ pid: number }];
      revealed = revealLink(communityId, managerId, r.id, r.signerId);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const waiting = await state.sqlClient`select 1 from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`;
        if (waiting.length > 0) break;
        if (Date.now() > deadline) throw new Error('the reveal never waited behind the signer row');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await tx`insert into esign_events (community_id, submission_id, signer_id, event_type, event_data) values (${communityId}, ${r.id}, ${r.signerId}, 'code_failed', '{}')`;
    });
    await expect(revealed).resolves.toMatchObject({ url: expect.stringContaining(r.slug) });
  });

  it('ties a signer to an account only when the account has that address', async () => {
    const [manager] = await state.db.select().from(state.dbModule.users).where(eq(state.dbModule.users.id, managerId));
    const make = async (people: Array<{ email: string; userId?: string }>) => {
      const roles = people.map((_, i) => `r${i}`);
      const { submission } = await createSubmission(communityId, managerId, {
        document: {
          name: 'Proxy', sourceDocumentPath: path,
          fieldsSchema: { version: 1, signerRoles: roles, fields: roles.map((role, i) => ({ id: `f${i}`, type: 'signature' as const, signerRole: role, page: 0, x: 10, y: 10 + i * 10, width: 20, height: 5, required: true })) },
        },
        signers: people.map((person, i) => ({ ...person, name: 'P', role: roles[i]!, sortOrder: i })),
        signingOrder: 'parallel', sendEmail: false,
      });
      const { esignSigners } = state.dbModule;
      return (await state.db.select().from(esignSigners).where(eq(esignSigners.submissionId, submission.id))).sort((a, b) => a.sortOrder - b.sortOrder).map((row) => row.userId);
    };
    expect(await make([{ email: 'ann@example.test', userId: managerId }, { email: manager!.email.toUpperCase(), userId: managerId }, { email: 'cy@example.test' }]))
      .toEqual([null, managerId, null]);
  });

  it('someone locked out of their signed copy is let back in by a code the manager sends', async () => {
    const r = await send(true);
    const { token } = await enterSigningCode(r.slug, r.ext, await ask(r), meta);
    await sign(r, token);
    await state.db.update(state.dbModule.esignSigners).set({ codeFailures: 15 }).where(eq(state.dbModule.esignSigners.id, r.signerId));
    expect((await getSignerContext(r.slug, r.ext)).locked).toBe(true);
    await resendCode(communityId, managerId, r.id, r.signerId);
    const again = await enterSigningCode(r.slug, r.ext, codeFromInbox(), meta);
    expect((await getSignerContext(r.slug, r.ext, { accessToken: again.token })).locked).toBe(false);
  });

  it('turning the code on does not shut out someone who signed before it', async () => {
    const r = await send(false);
    const created = await state.db.insert(state.dbModule.esignSigners).values({
      communityId, submissionId: r.id, externalId: `sg-extra-${r.id}`, email: 'late@example.test', role: 'other', slug: `slug-extra-${r.id}`, sortOrder: 1, status: 'pending',
    }).returning({ id: state.dbModule.esignSigners.id });
    expect(created).toHaveLength(1);
    await sign(r);
    await setCodeRequired(communityId, managerId, r.id, true);
    expect((await getSignerContext(r.slug, r.ext)).locked).toBe(false);
    expect((await getSignerContext(`slug-extra-${r.id}`, r.ext)).locked).toBe(true);
  });
});
