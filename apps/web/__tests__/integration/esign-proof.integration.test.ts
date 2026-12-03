/**
 * Slice 6, proof (C22, C23, C50), against a real database: the history cannot
 * be edited, one page view writes one "opened", a finished request carries its
 * certificate and its hash, each consent names its wording, and "Sign on paper
 * instead" closes the request as itself.
 *
 * Only storage is replaced (the in-memory bucket the sanctioned setup provides),
 * so the real flattener reads a real PDF and writes the real certificate.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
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
  askedForPaper,
  declineSigning,
  getSignerContext,
  submitSignature,
} from '@/lib/services/esign-service';
import { ESIGN_CONSENT_TEXT, ESIGN_CONSENT_VERSION, ESIGN_DISCLOSURE } from '@propertypro/shared';
import { createScopedClient } from '@propertypro/db';
import { buildCertificateFacts } from '@/lib/services/esign/certificate';

requireDatabaseUrlInCI('esign-proof');

const describeDb = getDescribeDb();

const PNG = solidPngDataUrl(40, 10, [0, 0, 0]);
const SOURCE_PATH = 'communities/test/proof.pdf';

describeDb('esign proof', () => {
  let state: TestKitState;
  let communityId: number;
  let demoCommunityId: number;
  let managerId: string;
  let managerName: string;
  let sourcePdf: Uint8Array;
  let counter = 0;

  interface Seeded {
    submissionId: number;
    externalId: string;
    signers: Array<{ id: number; slug: string }>;
  }

  async function seedRequest(
    signerCount: number,
    opts: { community?: number; requireCode?: boolean; userId?: string; sourceDocumentPath?: string } = {},
  ): Promise<Seeded> {
    const { esignSubmissions, esignSigners } = state.dbModule;
    counter += 1;
    const tag = `${state.runSuffix}-proof-${counter}`;
    const roles = Array.from({ length: signerCount }, (_, i) => `role${i}`);
    const [submission] = await state.db
      .insert(esignSubmissions)
      .values({
        communityId: opts.community ?? communityId,
        fieldsSchema: {
          version: 1,
          signerRoles: roles,
          fields: roles.map((role, i) => ({
            id: `sig-${i}`, type: 'signature', signerRole: role, page: 0, x: 10, y: 10 + i * 10, width: 20, height: 5, required: true,
          })),
        },
        sourceDocumentPath: opts.sourceDocumentPath ?? SOURCE_PATH,
        externalId: `ext-${tag}`,
        status: 'pending',
        signingOrder: 'parallel',
        requireCode: opts.requireCode ?? false,
        messageSubject: `Proxy ${tag}`,
        createdBy: managerId,
      })
      .returning({ id: esignSubmissions.id });
    const signers = [];
    for (const [i, role] of roles.entries()) {
      const slug = `slug-${tag}-${i}`;
      const [row] = await state.db
        .insert(esignSigners)
        .values({
          communityId: opts.community ?? communityId,
          submissionId: submission!.id,
          externalId: `sg-${tag}-${i}`,
          userId: i === 0 ? (opts.userId ?? null) : null,
          email: `s${i}-${tag}@example.test`,
          name: `Signer ${i}`,
          role,
          slug,
          sortOrder: i,
        })
        .returning({ id: esignSigners.id });
      signers.push({ id: row!.id, slug });
    }
    return { submissionId: submission!.id, externalId: `ext-${tag}`, signers };
  }

  const body = (i: number, version: string | undefined = ESIGN_CONSENT_VERSION) => ({
    signedValues: { [`k${i}`]: { fieldId: `sig-${i}`, type: 'signature' as const, value: PNG, signedAt: new Date().toISOString() } },
    consentGiven: true as const,
    consentVersion: version,
  });
  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const sign = (seeded: Seeded, i: number, version?: string) =>
    submitSignature(seeded.signers[i]!.slug, body(i, version), `203.0.113.${10 + i}`, IPHONE, seeded.externalId);

  async function events(submissionId: number) {
    const { esignEvents } = state.dbModule;
    return state.db.select().from(esignEvents).where(eq(esignEvents.submissionId, submissionId)).orderBy(asc(esignEvents.id));
  }

  async function audit(submissionId: number) {
    const { complianceAuditLog } = state.dbModule;
    return state.db
      .select()
      .from(complianceAuditLog)
      .where(and(eq(complianceAuditLog.resourceType, 'esign_submission'), eq(complianceAuditLog.resourceId, String(submissionId))));
  }

  beforeAll(async () => {
    state = await initTestKit();
    await seedCommunities(state, MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA' || c.key === 'communityB'));
    communityId = requireCommunity(state, 'communityA').id;
    demoCommunityId = requireCommunity(state, 'communityB').id;
    const { communities, users } = state.dbModule;
    await state.db.update(communities).set({ isDemo: true }).where(eq(communities.id, demoCommunityId));
    await seedUsers(state, MULTI_TENANT_USERS.filter((u) => u.key === 'camA'));
    managerId = requireUser(state, 'camA').id;
    const [manager] = await state.db.select({ fullName: users.fullName }).from(users).where(eq(users.id, managerId));
    managerName = manager!.fullName!;
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    sourcePdf = await doc.save();
  });

  afterAll(async () => {
    if (state) await teardownTestKit(state);
  });

  beforeEach(() => {
    putStorageObject('documents', SOURCE_PATH, sourcePdf);
  });

  // -------------------------------------------------------------------------
  // C50: a page view writes one "opened", however many arrive at once
  // -------------------------------------------------------------------------

  it('eight page loads at once write exactly one opened event, and later loads write none', async () => {
    const seeded = await seedRequest(1);
    const slug = seeded.signers[0]!.slug;
    const load = () => getSignerContext(slug, seeded.externalId, { markOpened: { ipAddress: '203.0.113.5', userAgent: IPHONE } });
    await Promise.all(Array.from({ length: 8 }, load));
    await load();
    const opened = (await events(seeded.submissionId)).filter((e) => e.eventType === 'opened');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.ipAddress).toBe('203.0.113.5');
  });

  it('a signature without a page load records no opened event', async () => {
    const seeded = await seedRequest(2);
    await sign(seeded, 0);
    expect((await events(seeded.submissionId)).filter((e) => e.eventType === 'opened')).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Append-only (0109)
  // -------------------------------------------------------------------------

  it('refuses to change or remove a real association\'s history, even by cascade', async () => {
    const seeded = await seedRequest(1);
    await getSignerContext(seeded.signers[0]!.slug, seeded.externalId, { markOpened: { ipAddress: '1.1.1.1', userAgent: 'x' } });
    const sql = state.sqlClient;
    await expect(sql`update esign_events set ip_address = '9.9.9.9' where submission_id = ${seeded.submissionId}`).rejects.toThrow(/append-only: UPDATE/);
    await expect(sql`delete from esign_events where submission_id = ${seeded.submissionId}`).rejects.toThrow(/append-only: DELETE/);
    await expect(sql`delete from esign_submissions where id = ${seeded.submissionId}`).rejects.toThrow(/esign_events is append-only/);
    await expect(sql`truncate esign_events`).rejects.toThrow(/append-only: TRUNCATE/);
    expect((await events(seeded.submissionId)).map((e) => e.ipAddress)).toEqual(['1.1.1.1']);
  });

  it('still lets the nightly reset clear a demo community\'s requests and history', async () => {
    const seeded = await seedRequest(1, { community: demoCommunityId });
    await getSignerContext(seeded.signers[0]!.slug, seeded.externalId, { markOpened: { ipAddress: '1.1.1.1', userAgent: 'x' } });
    // The order scripts/reset-demo.ts deletes in, then the seed's own delete.
    await state.sqlClient`delete from esign_events where community_id = ${demoCommunityId}`;
    await state.sqlClient`delete from esign_signers where submission_id = ${seeded.submissionId}`;
    await state.sqlClient`delete from esign_submissions where id = ${seeded.submissionId}`;
    expect(await events(seeded.submissionId)).toHaveLength(0);
  });

  it('does not let a demo row be moved into a real association\'s history', async () => {
    const seeded = await seedRequest(1, { community: demoCommunityId });
    await getSignerContext(seeded.signers[0]!.slug, seeded.externalId, { markOpened: { ipAddress: '1.1.1.1', userAgent: 'x' } });
    await expect(
      state.sqlClient`update esign_events set community_id = ${communityId} where submission_id = ${seeded.submissionId}`,
    ).rejects.toThrow(/append-only: UPDATE/);
    await state.sqlClient`update esign_events set ip_address = '2.2.2.2' where submission_id = ${seeded.submissionId}`;
  });

  // -------------------------------------------------------------------------
  // C23 + C22: certificate, hash, consent version, audit
  // -------------------------------------------------------------------------

  it('finishes with a certificate page and a hash of the stored file, and records each consent with its wording and version', async () => {
    const { esignSubmissions, esignSigners, esignEvents, esignConsent } = state.dbModule;
    const seeded = await seedRequest(2, { requireCode: true, userId: managerId });
    // A manager let both through without the code; one of them by name, on the record.
    await state.db.update(esignSigners).set({ codeWaivedAt: new Date() }).where(eq(esignSigners.submissionId, seeded.submissionId));
    await state.db.insert(esignEvents).values(
      seeded.signers.map((s) => ({ communityId, submissionId: seeded.submissionId, signerId: s.id, eventType: 'code_waived', eventData: { by: managerId } })),
    );

    await sign(seeded, 0);
    const done = await sign(seeded, 1);
    expect(done.submissionStatus).toBe('completed');

    const [submission] = await state.db.select().from(esignSubmissions).where(eq(esignSubmissions.id, seeded.submissionId));
    const stored = getStoredStorageObjects().find((o) => o.path === submission!.signedDocumentPath)!;
    expect(submission!.documentHash).toBe(crypto.createHash('sha256').update(stored.bytes).digest('hex'));
    const pdf = await PDFDocument.load(stored.bytes);
    expect(pdf.getPageCount()).toBe(2);

    const history = await events(seeded.submissionId);
    const consents = history.filter((e) => e.eventType === 'consent_given');
    expect(consents).toHaveLength(2);
    for (const consent of consents) {
      expect(consent.eventData).toEqual({ consentText: ESIGN_CONSENT_TEXT, consentVersion: ESIGN_CONSENT_VERSION, disclosure: ESIGN_DISCLOSURE });
    }
    const [consentRow] = await state.db.select().from(esignConsent).where(eq(esignConsent.userId, managerId));
    expect(consentRow!.consentVersion).toBe(ESIGN_CONSENT_VERSION);
    expect(history.filter((e) => e.eventType === 'signer_completed').map((e) => (e.eventData as { identifiedBy: string }).identifiedBy)).toEqual([
      'code_waived',
      'code_waived',
    ]);

    expect((await audit(seeded.submissionId)).map((row) => row.action)).toEqual(['esign_submission_completed']);

    // What the certificate page was drawn from, read back the way finalizing reads it.
    const facts = await buildCertificateFacts({
      scoped: createScopedClient(communityId),
      communityId,
      submission: submission as unknown as Record<string, unknown>,
      signerRows: (await state.db.select().from(esignSigners).where(eq(esignSigners.submissionId, seeded.submissionId))) as unknown as Array<Record<string, unknown>>,
      documentName: 'Proxy',
      completedAt: submission!.completedAt!,
    });
    expect(facts.signers.map((s) => [s.name, s.email, s.userAgent, s.identifiedBy, s.waivedBy, s.consentVersion])).toEqual([
      ['Signer 0', expect.stringMatching(/^s•••@example\.test$/), IPHONE, 'code_waived', managerName, ESIGN_CONSENT_VERSION],
      ['Signer 1', expect.stringMatching(/^s•••@example\.test$/), IPHONE, 'code_waived', managerName, ESIGN_CONSENT_VERSION],
    ]);
    // The full address and IP stay in the history the managers read.
    expect(history.filter((e) => e.eventType === 'signer_completed').map((e) => e.ipAddress)).toEqual(['203.0.113.10', '203.0.113.11']);
    expect(facts.signers[0]!.disclosure).toEqual(ESIGN_DISCLOSURE);
  });

  it('audits a signed copy that could not be made, once', async () => {
    const seeded = await seedRequest(1, { sourceDocumentPath: 'communities/test/missing.pdf' });
    const result = await sign(seeded, 0);
    expect(result.submissionStatus).toBe('processing_failed');
    expect((await audit(seeded.submissionId)).map((row) => row.action)).toEqual(['esign_submission_finalize_failed']);
  });

  it('refuses a signature from a page that showed older wording, and stores nothing', async () => {
    const seeded = await seedRequest(1);
    await expect(sign(seeded, 0, '2020-01-01')).rejects.toThrow('The terms on this page were updated');
    const { consentVersion: _omitted, ...noVersion } = body(0);
    await expect(
      submitSignature(seeded.signers[0]!.slug, noVersion, '203.0.113.1', IPHONE, seeded.externalId),
    ).rejects.toThrow('The terms on this page were updated');
    const history = await events(seeded.submissionId);
    expect(history.filter((e) => e.eventType === 'signer_completed' || e.eventType === 'consent_given')).toHaveLength(0);
  });

  it('"Sign on paper instead" closes the request, records it as paper, audits it, and is remembered for the signer', async () => {
    const { esignSubmissions } = state.dbModule;
    const seeded = await seedRequest(2);
    await declineSigning(seeded.signers[1]!.slug, 'Mail it to me', seeded.externalId, { ipAddress: '203.0.113.9', userAgent: IPHONE }, null, {
      onPaper: true,
    });

    const [submission] = await state.db.select().from(esignSubmissions).where(eq(esignSubmissions.id, seeded.submissionId));
    expect(submission!.status).toBe('declined');
    const declined = (await events(seeded.submissionId)).filter((e) => e.eventType === 'declined');
    expect(declined).toHaveLength(1);
    expect(declined[0]!.eventData).toEqual({ reason: 'Mail it to me', paper: true });
    const rows = await audit(seeded.submissionId);
    expect(rows.map((row) => [row.action, (row.metadata as { onPaper?: boolean }).onPaper])).toEqual([['esign_submission_declined', true]]);

    const context = await getSignerContext(seeded.signers[1]!.slug, seeded.externalId);
    expect(await askedForPaper(context)).toBe(true);
    const other = await getSignerContext(seeded.signers[0]!.slug, seeded.externalId);
    expect(await askedForPaper(other)).toBe(false);
  });

  it('a plain decline is audited as a decline, not paper', async () => {
    const seeded = await seedRequest(1);
    await declineSigning(seeded.signers[0]!.slug, undefined, seeded.externalId, { ipAddress: '203.0.113.9', userAgent: 'x' });
    expect((await audit(seeded.submissionId)).map((row) => (row.metadata as { onPaper?: boolean }).onPaper)).toEqual([false]);
  });
});
