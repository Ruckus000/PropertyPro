/**
 * Signing, declining, cancelling and finalizing at the same moment must leave a
 * request in one coherent state. The guards are conditional updates on rows
 * Postgres locks, so only a real database can show them hold.
 *
 * Nothing is replaced but the places the sanctioned test setup already replaces:
 * storage is the in-memory bucket in `providers/test-storage-provider`, so the
 * real flattener reads a real PDF and its upload is counted; everything else,
 * the transactions, the locks and the finalization itself, runs for real. A
 * race that needs one request to land between another's read and write is made
 * with a row lock held on a separate connection, not by hooking the code.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import type { Sql } from 'postgres';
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
} from './helpers/multi-tenant-test-kit';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import { MULTI_TENANT_USERS } from '../fixtures/multi-tenant-users';
import { getStoredStorageObjects, putStorageObject } from './providers/test-storage-provider';
import { solidPngDataUrl } from '../esign/helpers/solid-png';
import {
  cancelSubmission,
  createSubmission,
  declineSigning,
  finalizeSubmission,
  sendReminder,
  submitSignature,
} from '@/lib/services/esign-service';
import { testInbox } from '@propertypro/email';
import { ESIGN_CONSENT_VERSION, ESIGN_MAX_REMINDERS } from '@propertypro/shared';

requireDatabaseUrlInCI('esign-signing-races');

const describeDb = getDescribeDb();

/** A real, opaque PNG: the server refuses an image that would print nothing. */
const PNG = solidPngDataUrl(40, 10, [0, 0, 0]);
const SOURCE_PATH = 'communities/test/doc.pdf';

describeDb('esign signing races', () => {
  let state: TestKitState;
  let communityId: number;
  let managerId: string;
  let sourcePdf: Uint8Array;
  let counter = 0;

  interface Seeded {
    submissionId: number;
    externalId: string;
    signers: Array<{ id: number; slug: string }>;
  }

  async function seedRequest(
    signerCount: number,
    opts: { signed?: boolean; status?: string; sourceDocumentPath?: string } = {},
  ): Promise<Seeded> {
    const { esignSubmissions, esignSigners } = state.dbModule;
    counter += 1;
    const tag = `${state.runSuffix}-${counter}`;
    const roles = Array.from({ length: signerCount }, (_, i) => `role${i}`);
    const fieldsSchema = {
      version: 1,
      signerRoles: roles,
      fields: roles.map((role, i) => ({
        id: `sig-${i}`, type: 'signature', signerRole: role, page: 0, x: 10, y: 10 + i * 10, width: 20, height: 5, required: true,
      })),
    };
    const [submission] = await state.db
      .insert(esignSubmissions)
      .values({
        communityId,
        fieldsSchema,
        sourceDocumentPath: opts.sourceDocumentPath ?? SOURCE_PATH,
        externalId: `ext-${tag}`,
        status: opts.status ?? 'pending',
        signingOrder: 'parallel',
        createdBy: managerId,
      })
      .returning({ id: esignSubmissions.id });
    const signers = [];
    for (const [i, role] of roles.entries()) {
      const slug = `slug-${tag}-${i}`;
      const [row] = await state.db
        .insert(esignSigners)
        .values({
          communityId,
          submissionId: submission!.id,
          externalId: `sg-${tag}-${i}`,
          email: `s${i}-${tag}@example.test`,
          role,
          slug,
          sortOrder: i,
          status: opts.signed ? 'completed' : 'pending',
          completedAt: opts.signed ? new Date() : null,
          signedValues: opts.signed
            ? { [`sig-${i}`]: { fieldId: `sig-${i}`, type: 'signature', value: PNG, signedAt: new Date().toISOString() } }
            : null,
        })
        .returning({ id: esignSigners.id });
      signers.push({ id: row!.id, slug });
    }
    return { submissionId: submission!.id, externalId: `ext-${tag}`, signers };
  }

  const signBody = (i: number) => ({
    signedValues: { [`k${i}`]: { fieldId: `sig-${i}`, type: 'signature' as const, value: PNG, signedAt: new Date().toISOString() } },
    consentGiven: true as const,
    consentVersion: ESIGN_CONSENT_VERSION,
  });
  const sign = (seeded: Seeded, i: number) =>
    submitSignature(seeded.signers[i]!.slug, signBody(i), '203.0.113.1', 'race-test', seeded.externalId);
  const decline = (seeded: Seeded, i: number) =>
    declineSigning(seeded.signers[i]!.slug, 'no', seeded.externalId, { ipAddress: '203.0.113.2', userAgent: 'race-test' });

  async function snapshot(seeded: Seeded) {
    const { esignSubmissions, esignSigners, esignEvents } = state.dbModule;
    const [submission] = await state.db.select().from(esignSubmissions).where(eq(esignSubmissions.id, seeded.submissionId));
    const signers = await state.db.select().from(esignSigners).where(eq(esignSigners.submissionId, seeded.submissionId));
    const events = await state.db.select().from(esignEvents).where(eq(esignEvents.submissionId, seeded.submissionId));
    const count = (type: string) => events.filter((event) => event.eventType === type).length;
    return { submission: submission!, signers, count };
  }

  /** The signed PDFs written for this request: one per finalization that ran. */
  const signedUploads = (seeded: Seeded) =>
    getStoredStorageObjects().filter((object) => object.path.includes(`/esign-signed/${seeded.submissionId}/`));

  /**
   * Waits until some other connection is blocked behind `holderPid`. A write
   * that is waiting on a row lock is, to Postgres, exactly "another request
   * has read and is now about to write", so this is a real interleaving point
   * and not a sleep.
   */
  async function waitUntilBlockedBehind(holderPid: number): Promise<void> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const rows = await state.sqlClient`
        select 1 from pg_stat_activity where ${holderPid} = any(pg_blocking_pids(pid))
      `;
      if (rows.length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('Nothing ever blocked behind the lock the test was holding');
  }

  beforeAll(async () => {
    state = await initTestKit();
    await seedCommunities(state, MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA'));
    communityId = requireCommunity(state, 'communityA').id;
    await seedUsers(state, MULTI_TENANT_USERS.filter((u) => u.key === 'camA'));
    managerId = requireUser(state, 'camA').id;
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    sourcePdf = await doc.save();
  });

  afterAll(async () => {
    if (state) await teardownTestKit(state);
  });

  beforeEach(() => {
    // The setup file empties the bucket before every test.
    putStorageObject('documents', SOURCE_PATH, sourcePdf);
  });

  it('a signature and a decline by the same signer: exactly one wins, and the request agrees', async () => {
    for (let round = 0; round < 5; round++) {
      const seeded = await seedRequest(1);
      const [signed, declined] = await Promise.allSettled([sign(seeded, 0), decline(seeded, 0)]);
      expect([signed.status, declined.status].filter((s) => s === 'fulfilled')).toHaveLength(1);

      const { submission, signers, count } = await snapshot(seeded);
      if (signed.status === 'fulfilled') {
        expect(signers[0]!.status).toBe('completed');
        expect(submission.status).toBe('completed');
        expect(count('declined')).toBe(0);
      } else {
        expect(signers[0]!.status).toBe('declined');
        expect(submission.status).toBe('declined');
        expect(count('signer_completed')).toBe(0);
        expect(signers[0]!.signedValues).toBeNull();
      }
    }
  });

  it('a signature and a cancel: a cancelled request is never finalized, a finalized one is never cancelled', async () => {
    for (let round = 0; round < 5; round++) {
      const seeded = await seedRequest(1);
      const [signed, cancelled] = await Promise.allSettled([
        sign(seeded, 0),
        cancelSubmission(communityId, managerId, seeded.submissionId),
      ]);

      const { submission, count } = await snapshot(seeded);
      if (submission.status === 'completed') {
        expect(cancelled.status).toBe('rejected');
        expect(count('cancelled')).toBe(0);
      } else {
        expect(submission.status).toBe('cancelled');
        expect(cancelled.status).toBe('fulfilled');
        expect(count('submission_completed')).toBe(0);
        expect(submission.signedDocumentPath).toBeNull();
        expect(signedUploads(seeded)).toHaveLength(0);
        // A signer who lost the race is told, in a sentence, with a 422.
        if (signed.status === 'rejected') {
          expect(signed.reason).toMatchObject({ statusCode: 422 });
        }
      }
    }
  });

  it('a cancel that commits while the signature waits on the request row stops the signature', async () => {
    const seeded = await seedRequest(1);
    let outcome: Promise<{ ok: true } | { ok: false; error: unknown }> | undefined;

    // Hold the request's row on another connection, as a cancel in flight does.
    await state.sqlClient.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const [holder] = await tx<Array<{ pid: number }>>`select pg_backend_pid() as pid`;
      const pid = holder!.pid;
      await tx`select id from esign_submissions where id = ${seeded.submissionId} for update`;

      // The signer's request reads the signer and the layout, then its first
      // write waits for this lock.
      outcome = sign(seeded, 0).then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      await waitUntilBlockedBehind(pid);

      await tx`update esign_submissions set status = 'cancelled', updated_at = now() where id = ${seeded.submissionId}`;
      await tx`
        insert into esign_events (community_id, submission_id, event_type, event_data)
        values (${communityId}, ${seeded.submissionId}, 'cancelled', ${JSON.stringify({ cancelledBy: managerId })}::jsonb)
      `;
    });

    const result = await outcome!;
    expect(result.ok).toBe(false);
    expect((result as { error: unknown }).error).toMatchObject({
      statusCode: 422,
      message: expect.stringContaining('canceled'),
    });

    const { submission, signers, count } = await snapshot(seeded);
    expect(submission.status).toBe('cancelled');
    expect(signers[0]!.status).toBe('pending');
    expect(signers[0]!.signedValues).toBeNull();
    expect(count('signer_completed')).toBe(0);
    expect(count('consent_given')).toBe(0);
    expect(signedUploads(seeded)).toHaveLength(0);
  });

  it('a decline that commits while the signature waits stops the signature the same way', async () => {
    const seeded = await seedRequest(1);
    let outcome: Promise<{ ok: true } | { ok: false; error: unknown }> | undefined;

    await state.sqlClient.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const [holder] = await tx<Array<{ pid: number }>>`select pg_backend_pid() as pid`;
      const pid = holder!.pid;
      await tx`select id from esign_submissions where id = ${seeded.submissionId} for update`;
      outcome = sign(seeded, 0).then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      await waitUntilBlockedBehind(pid);
      await tx`update esign_submissions set status = 'declined', updated_at = now() where id = ${seeded.submissionId}`;
      await tx`update esign_signers set status = 'declined' where id = ${seeded.signers[0]!.id}`;
    });

    const result = await outcome!;
    expect(result.ok).toBe(false);
    expect((result as { error: unknown }).error).toMatchObject({ statusCode: 422 });
    const { signers, count } = await snapshot(seeded);
    expect(signers[0]!.signedValues).toBeNull();
    expect(count('signer_completed')).toBe(0);
  });

  it('a double submit records one signature and one consent event; the second is refused', async () => {
    const seeded = await seedRequest(2);
    const results = await Promise.allSettled([sign(seeded, 0), sign(seeded, 0)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ statusCode: 422 });

    const { signers, count } = await snapshot(seeded);
    expect(signers.filter((s) => s.status === 'completed')).toHaveLength(1);
    expect(count('signer_completed')).toBe(1);
    expect(count('consent_given')).toBe(1);
  });

  it('two last signers at once: both are saved and the document is finalized exactly once', async () => {
    const seeded = await seedRequest(2);
    const results = await Promise.all([sign(seeded, 0), sign(seeded, 1)]);
    expect(results.every((r) => r.success)).toBe(true);

    const { submission, signers, count } = await snapshot(seeded);
    expect(signers.every((s) => s.status === 'completed')).toBe(true);
    expect(submission.status).toBe('completed');
    expect(signedUploads(seeded)).toHaveLength(1);
    expect(submission.signedDocumentPath).toBe(signedUploads(seeded)[0]!.path);
    expect(count('submission_completed')).toBe(1);
    // What was stored is a real PDF with the signatures drawn on it.
    const signed = await PDFDocument.load(signedUploads(seeded)[0]!.bytes);
    // The document's one page, then the certificate page (C23).
    expect(signed.getPageCount()).toBe(2);
  });

  it('after one signer declines, the other can no longer sign and nothing of theirs is stored', async () => {
    const seeded = await seedRequest(2);
    await decline(seeded, 0);
    await expect(sign(seeded, 1)).rejects.toMatchObject({ statusCode: 422 });

    const { submission, signers } = await snapshot(seeded);
    expect(submission.status).toBe('declined');
    expect(signers.find((s) => s.id === seeded.signers[1]!.id)!.signedValues).toBeNull();
  });

  it('a request left pending with every signer signed is finalized by the manager retry', async () => {
    // The process died after the last signature committed and before finalizing.
    const seeded = await seedRequest(2, { signed: true });
    expect((await snapshot(seeded)).submission.status).toBe('pending');

    const result = await finalizeSubmission(communityId, seeded.submissionId, { userId: managerId });
    expect(result.status).toBe('completed');
    expect(signedUploads(seeded)).toHaveLength(1);
    expect((await snapshot(seeded)).submission.signedDocumentPath).toBe(signedUploads(seeded)[0]!.path);
  });

  it('a request whose signed copy failed is retried once the file is back', async () => {
    // Nothing is stored at this path yet, so the flattener's download fails.
    const absent = 'communities/test/absent.pdf';
    const seeded = await seedRequest(1, { sourceDocumentPath: absent });
    const first = await sign(seeded, 0);
    expect(first.submissionStatus).toBe('processing_failed');
    expect(first.message).toContain('Your signature is saved');
    expect((await snapshot(seeded)).submission.status).toBe('processing_failed');
    expect(signedUploads(seeded)).toHaveLength(0);

    putStorageObject('documents', absent, sourcePdf);
    const retried = await finalizeSubmission(communityId, seeded.submissionId, { userId: managerId });
    expect(retried.status).toBe('completed');
    expect(signedUploads(seeded)).toHaveLength(1);
  });

  it('cancels a request whose signed copy failed, and one stuck processing for over two minutes, but not a fresh one', async () => {
    const { esignSubmissions } = state.dbModule;

    const failed = await seedRequest(1, { signed: true, status: 'processing_failed' });
    await cancelSubmission(communityId, managerId, failed.submissionId);
    expect((await snapshot(failed)).submission.status).toBe('cancelled');
    expect((await snapshot(failed)).count('cancelled')).toBe(1);

    const stuck = await seedRequest(1, { signed: true, status: 'processing' });
    await expect(cancelSubmission(communityId, managerId, stuck.submissionId)).rejects.toMatchObject({
      statusCode: 422,
    });
    expect((await snapshot(stuck)).submission.status).toBe('processing');

    await state.db
      .update(esignSubmissions)
      .set({ updatedAt: new Date(Date.now() - 3 * 60_000) })
      .where(eq(esignSubmissions.id, stuck.submissionId));
    await cancelSubmission(communityId, managerId, stuck.submissionId);
    expect((await snapshot(stuck)).submission.status).toBe('cancelled');

    const done = await seedRequest(1, { signed: true, status: 'completed' });
    await expect(cancelSubmission(communityId, managerId, done.submissionId)).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  it('two managers finalizing at once finalize it once; the other is told why', async () => {
    const seeded = await seedRequest(1, { signed: true, status: 'processing_failed' });
    const results = await Promise.allSettled([
      finalizeSubmission(communityId, seeded.submissionId, { userId: managerId }),
      finalizeSubmission(communityId, seeded.submissionId, { userId: managerId }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(signedUploads(seeded)).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ statusCode: 422 });
  });

  it('refuses to finalize a fresh processing claim, and retakes one older than two minutes', async () => {
    const { esignSubmissions } = state.dbModule;
    const seeded = await seedRequest(1, { signed: true, status: 'processing' });
    await expect(finalizeSubmission(communityId, seeded.submissionId, { userId: managerId })).rejects.toThrow(
      'being finalized right now',
    );
    expect(signedUploads(seeded)).toHaveLength(0);

    // `updated_at` is maintained by the scoped client, so age it directly.
    await state.db
      .update(esignSubmissions)
      .set({ updatedAt: new Date(Date.now() - 3 * 60_000) })
      .where(eq(esignSubmissions.id, seeded.submissionId));
    const result = await finalizeSubmission(communityId, seeded.submissionId, { userId: managerId });
    expect(result.status).toBe('completed');
    expect(signedUploads(seeded)).toHaveLength(1);
  });

  it('does not finalize a pending request that still has an unsigned signer', async () => {
    const seeded = await seedRequest(2);
    await sign(seeded, 0);
    await expect(finalizeSubmission(communityId, seeded.submissionId, { userId: managerId })).rejects.toThrow(
      'until every signer has signed',
    );
    expect(signedUploads(seeded)).toHaveLength(0);
  });

  /** The reminders that reached the provider for one signer of a seeded request. */
  const remindersTo = async (seeded: Seeded, i: number) => {
    const { esignSigners } = state.dbModule;
    const [signer] = await state.db.select().from(esignSigners).where(eq(esignSigners.id, seeded.signers[i]!.id));
    return {
      signer: signer!,
      emails: testInbox.filter((m) => m.to === signer!.email && m.subject.startsWith('Reminder:')),
    };
  };
  const remind = (seeded: Seeded, i: number) =>
    sendReminder(communityId, managerId, seeded.submissionId, seeded.signers[i]!.id);

  it('reminders asked for all at once stop at the cap: no more emails than reminders counted', async () => {
    const seeded = await seedRequest(1);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => remind(seeded, 0)));

    const { signer, emails } = await remindersTo(seeded, 0);
    expect(emails).toHaveLength(ESIGN_MAX_REMINDERS);
    expect(signer.reminderCount).toBe(ESIGN_MAX_REMINDERS);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(ESIGN_MAX_REMINDERS);
    for (const refused of results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')) {
      expect(refused.reason).toMatchObject({ statusCode: 422, message: expect.stringContaining('most allowed') });
    }
    expect((await snapshot(seeded)).count('reminder_sent')).toBe(ESIGN_MAX_REMINDERS);
  });

  it('a reminder the provider refuses gives its place back', async () => {
    const seeded = await seedRequest(1);
    // The unconfigured provider is the inbox itself, so refusing the write is a refused send.
    testInbox.push = () => {
      throw new Error('test: the provider refused the message');
    };
    try {
      await expect(remind(seeded, 0)).rejects.toMatchObject({ code: 'ESIGN_REMINDER_NOT_SENT' });
    } finally {
      delete (testInbox as { push?: unknown }).push;
    }

    const { signer } = await remindersTo(seeded, 0);
    expect(signer.reminderCount).toBe(0);
    expect(signer.lastReminderAt).toBeNull();
    expect((await snapshot(seeded)).count('reminder_sent')).toBe(0);

    await remind(seeded, 0);
    expect((await remindersTo(seeded, 0)).signer.reminderCount).toBe(1);
  });

  describe('when an insert inside a transaction fails, nothing else in it stays', () => {
    /**
     * A trigger that refuses one event for one request, installed for the
     * length of the test. It names the request in its condition, so tests in
     * other files that share this database never meet it.
     */
    async function failingEventInsert(eventType: string, condition: string, name: string) {
      await state.sqlClient.unsafe(`
        create function ${name}() returns trigger language plpgsql as $$
        begin
          if new.event_type = '${eventType}' and ${condition} then
            raise exception 'test: refusing the ${eventType} event';
          end if;
          return new;
        end $$;
        create trigger ${name} before insert on esign_events
          for each row execute function ${name}();
      `);
      return async () => {
        await state.sqlClient.unsafe(`
          drop trigger if exists ${name} on esign_events;
          drop function if exists ${name}();
        `);
      };
    }

    it('a signature whose last event cannot be written leaves the signer, the request and the earlier event untouched', async () => {
      const seeded = await seedRequest(1);
      const name = `esign_refuse_${state.runSuffix.replace(/-/g, '_')}_sign`;
      // The consent event is the last write, so everything before it has to be taken back.
      const remove = await failingEventInsert('consent_given', `new.submission_id = ${seeded.submissionId}`, name);
      try {
        await expect(sign(seeded, 0)).rejects.toThrow();
      } finally {
        await remove();
      }

      const { submission, signers, count } = await snapshot(seeded);
      expect(signers[0]!.status).toBe('pending');
      expect(signers[0]!.signedValues).toBeNull();
      expect(signers[0]!.completedAt).toBeNull();
      expect(submission.status).toBe('pending');
      expect(count('signer_completed')).toBe(0);
      expect(count('consent_given')).toBe(0);
      expect(signedUploads(seeded)).toHaveLength(0);

      // Nothing was left half done: the same signer can still sign.
      await expect(sign(seeded, 0)).resolves.toMatchObject({ success: true, submissionStatus: 'completed' });
    });

    it('a request whose first event cannot be written leaves neither the request nor its signers', async () => {
      const documentName = `Refused ${state.runSuffix}-${(counter += 1)}`;
      const name = `esign_refuse_${state.runSuffix.replace(/-/g, '_')}_create`;
      const remove = await failingEventInsert(
        'created',
        `new.event_data->>'templateName' = '${documentName}'`,
        name,
      );
      const email = `nobody-${state.runSuffix}-${counter}@example.test`;
      try {
        await expect(
          createSubmission(communityId, managerId, {
            document: {
              name: documentName,
              sourceDocumentPath: SOURCE_PATH,
              fieldsSchema: {
                version: 1,
                signerRoles: ['owner'],
                fields: [
                  { id: 'sig', type: 'signature', signerRole: 'owner', page: 0, x: 10, y: 10, width: 20, height: 5, required: true },
                ],
              },
            },
            signers: [{ email, name: 'Nobody', role: 'owner', sortOrder: 0 }],
            signingOrder: 'parallel',
            sendEmail: false,
          }),
        ).rejects.toThrow();
      } finally {
        await remove();
      }

      const { esignSubmissions, esignSigners } = state.dbModule;
      const submissions = await state.db
        .select({ id: esignSubmissions.id })
        .from(esignSubmissions)
        .where(eq(esignSubmissions.messageSubject, documentName));
      const signerRows = await state.db
        .select({ id: esignSigners.id })
        .from(esignSigners)
        .where(eq(esignSigners.email, email));
      expect(submissions).toEqual([]);
      expect(signerRows).toEqual([]);
    });
  });
});
