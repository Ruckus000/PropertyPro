/**
 * A completed signature request is filed into Documents as a managers-only
 * record, once, and reaches no one else (owner decision 2026-11-30, C25).
 *
 * Real database and real completion: the signer signs through `submitSignature`,
 * which finalizes and files. Storage is the in-memory bucket and email the test
 * inbox, as the shared setup arranges. Residents are asked through the same
 * routes they use, so a case passes only if the filed document is invisible to
 * them and visible to a manager. Filing failures are real: a trigger refuses
 * the document insert ("Fail before …" titles), or the audit row written just
 * after it ("Fail after …"), for this file's requests only.
 */
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { testInbox } from '@propertypro/email';
import {
  apiUrl,
  getDescribeDb,
  initTestKit,
  jsonRequest,
  parseJson,
  requireCommunity,
  requireDatabaseUrlInCI,
  requireUser,
  seedCommunities,
  seedUsers,
  setActor,
  teardownTestKit,
  type TestKitState,
} from './helpers/multi-tenant-test-kit';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import {
  MULTI_TENANT_USERS,
  type MultiTenantUserFixture,
  type MultiTenantUserKey,
} from '../fixtures/multi-tenant-users';
import { putStorageObject } from './providers/test-storage-provider';
import { getCapturedNotifications } from './providers/test-capture-sinks';
import { solidPngDataUrl } from '../esign/helpers/solid-png';

import { createSubmission, finalizeSubmission, submitSignature } from '@/lib/services/esign-service';
import { fileSignedRecord } from '@/lib/services/esign/filing';
import { ESIGN_CONSENT_VERSION } from '@propertypro/shared';

requireDatabaseUrlInCI('esign-filing');

const describeDb = getDescribeDb();

const OWNER_KEY = 'ownerA' as MultiTenantUserKey;
const OWNER_FIXTURE: MultiTenantUserFixture = {
  key: OWNER_KEY,
  communityKey: 'communityA',
  role: 'resident',
  isUnitOwner: true,
  displayTitle: 'Owner',
  emailPrefix: 'filing-owner-a',
  fullName: 'Filing Owner A',
};

const PNG = solidPngDataUrl(40, 10, [0, 0, 0]);
const SOURCE_PATH = 'communities/test/filing.pdf';

describeDb('esign filing into Documents', () => {
  let state: TestKitState;
  let communityId: number;
  let senderId: string;
  let sourcePdf: Uint8Array;
  let counter = 0;

  /** A one-signer request, signed: completion runs, and with it filing. */
  async function sendAndSign(subject?: string, starterKey?: string) {
    counter += 1;
    const tag = `${state.runSuffix}-${counter}`;
    const sent = await createSubmission(communityId, senderId, {
      ...(starterKey
        ? {
            starter: {
              key: starterKey,
              code: 'X-1',
              communityType: 'condo_718',
              fingerprint: '00000000',
              termsVersion: '2026-12-08',
              unit: '4B',
              details: {},
            },
          }
        : {}),
      document: {
        name: `Filing ${tag}`,
        sourceDocumentPath: SOURCE_PATH,
        fieldsSchema: {
          version: 1,
          signerRoles: ['owner'],
          fields: [
            { id: 'sig', type: 'signature' as const, signerRole: 'owner', page: 0, x: 10, y: 10, width: 20, height: 5, required: true },
          ],
        },
      },
      signers: [{ email: `filing-${tag}@example.test`, name: 'Filing Signer', role: 'owner', sortOrder: 0 }],
      signingOrder: 'parallel',
      sendEmail: false,
      messageSubject: subject ?? `Proxy ${tag}`,
    });
    await submitSignature(
      sent.signers[0]!.slug as string,
      {
        signedValues: { k: { fieldId: 'sig', type: 'signature', value: PNG, signedAt: new Date().toISOString() } },
        consentGiven: true,
        consentVersion: ESIGN_CONSENT_VERSION,
      },
      '203.0.113.9',
      'filing-test',
      sent.submission.externalId,
    );
    return sent.submission.id;
  }

  async function submissionRow(id: number) {
    const { esignSubmissions } = state.dbModule;
    const [row] = await state.db.select().from(esignSubmissions).where(eq(esignSubmissions.id, id));
    return row!;
  }

  async function liveDocumentsAt(filePath: string) {
    const { documents } = state.dbModule;
    return state.db
      .select()
      .from(documents)
      .where(and(eq(documents.filePath, filePath), isNull(documents.deletedAt)));
  }

  async function eventTypes(id: number) {
    const { esignEvents } = state.dbModule;
    const rows = await state.db.select().from(esignEvents).where(eq(esignEvents.submissionId, id));
    return rows.map((row) => row.eventType);
  }

  /** Turn on or off the trigger that makes filing fail, before or after the document insert. */
  async function failFiling(where: 'before' | 'after', on: boolean) {
    const [name, table, when] =
      where === 'before'
        ? ['pp_test_fail_filing_doc', 'documents', "new.title like 'Fail before %'"]
        : [
            'pp_test_fail_filing_audit',
            'compliance_audit_log',
            "new.resource_type = 'document' and new.new_values->>'title' like 'Fail after %'",
          ];
    await state.sqlClient.unsafe(`drop trigger if exists ${name} on ${table}`);
    if (on) {
      await state.sqlClient.unsafe(
        `create trigger ${name} before insert on ${table} for each row when (${when}) execute function pp_test_fail_filing()`,
      );
    }
  }

  async function listedIds(): Promise<number[]> {
    const route = await import('../../src/app/api/v1/documents/route');
    const res = await route.GET(
      jsonRequest(apiUrl(`/api/v1/documents?communityId=${communityId}&pageSize=100`), 'GET'),
    );
    expect(res.status).toBe(200);
    const body = await parseJson<{ data: { data: Array<{ id: number }> } }>(res);
    return body.data.data.map((d) => d.id);
  }

  async function downloadStatus(documentId: number): Promise<number> {
    const route = await import('../../src/app/api/v1/documents/[id]/download/route');
    const res = await route.GET(
      new NextRequest(apiUrl(`/api/v1/documents/${documentId}/download?communityId=${communityId}`)),
      { params: Promise.resolve({ id: String(documentId) }) },
    );
    return res.status;
  }

  beforeAll(async () => {
    state = await initTestKit();
    await seedCommunities(state, MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA'));
    communityId = requireCommunity(state, 'communityA').id;
    await seedUsers(state, [
      ...MULTI_TENANT_USERS.filter((u) => ['camA', 'actorA', 'tenantA'].includes(u.key)),
      OWNER_FIXTURE,
    ]);
    senderId = requireUser(state, 'camA').id;
    await state.sqlClient.unsafe(
      `create or replace function pp_test_fail_filing() returns trigger language plpgsql as $$ begin raise exception 'injected filing failure'; end $$`,
    );
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    sourcePdf = await doc.save();
  });

  afterAll(async () => {
    if (!state) return;
    await failFiling('before', false);
    await failFiling('after', false);
    await teardownTestKit(state);
  });

  beforeEach(() => {
    putStorageObject('documents', SOURCE_PATH, sourcePdf);
  });

  it('files the signed PDF once, as a draft that tells no one', async () => {
    const id = await sendAndSign('Unit 4B limited proxy');
    const sub = await submissionRow(id);
    expect(sub.status).toBe('completed');
    expect(sub.linkedDocumentId).not.toBeNull();

    const docs = await liveDocumentsAt(sub.signedDocumentPath!);
    expect(docs).toHaveLength(1);
    const [doc] = docs;
    expect(doc!.id).toBe(sub.linkedDocumentId);
    // The date it was completed, on the community's calendar, tells two copies apart.
    expect(doc!.title).toMatch(/^Unit 4B limited proxy, [A-Z][a-z]{2} \d{1,2}, \d{4} \(signed\)$/);
    // Only a starter form chooses a category.
    expect(doc!.categoryId).toBeNull();
    // The managers-only guarantee.
    expect(doc!.postedAt).toBeNull();
    expect(doc!.publicAccess).toBe(false);
    expect(doc!.mimeType).toBe('application/pdf');
    expect(await eventTypes(id)).toContain('filed_in_documents');

    // No email, no queued notice, no in-app notice about the document.
    expect(getCapturedNotifications().filter((n) => n.event.type === 'document_posted')).toEqual([]);
    expect(testInbox.filter((m) => /document/i.test(m.subject) && !/sign/i.test(m.subject))).toEqual([]);
    const notices = await state.sqlClient`
      select count(*)::int as n from notifications
      where community_id = ${communityId} and source_type = 'document' and source_id = ${String(doc!.id)}`;
    expect(notices[0]!.n).toBe(0);
  });

  it("files a starter form's signed copy in the category the form names, found by name", async () => {
    const { documentCategories, documents } = state.dbModule;
    const [community] = await state.sqlClient`select community_type from communities where id = ${communityId}`;
    const expected = community!.community_type === 'apartment' ? 'Communications' : 'Correspondence';
    const existing = await state.db
      .select({ id: documentCategories.id })
      .from(documentCategories)
      .where(and(eq(documentCategories.communityId, communityId), eq(documentCategories.name, expected), isNull(documentCategories.deletedAt)));
    const categoryId =
      existing[0]?.id ??
      (await state.db.insert(documentCategories).values({ communityId, name: expected }).returning({ id: documentCategories.id }))[0]!.id;

    const id = await sendAndSign(`Pet registration, Maria Pena, Unit 4B ${state.runSuffix}`, 'pet-registration');
    const [doc] = await state.db.select().from(documents).where(eq(documents.id, (await submissionRow(id)).linkedDocumentId!));
    expect(doc!.categoryId).toBe(categoryId);
    expect(doc!.postedAt).toBeNull();
  });

  it.each([['tenantA'], [OWNER_KEY]] as Array<[MultiTenantUserKey]>)(
    '%s cannot list or download the filed document; a manager can',
    async (resident) => {
      const id = await sendAndSign();
      const documentId = (await submissionRow(id)).linkedDocumentId!;

      setActor(state, resident);
      expect(await listedIds()).not.toContain(documentId);
      expect(await downloadStatus(documentId)).toBe(404);

      setActor(state, 'camA');
      expect(await listedIds()).toContain(documentId);
      expect(await downloadStatus(documentId)).toBeLessThan(400);
    },
  );

  it('is not on the public association website', async () => {
    const id = await sendAndSign();
    const documentId = (await submissionRow(id)).linkedDocumentId!;
    expect(documentId).toBeGreaterThan(0);
    const { getPublicCommunityScopedReader } = await import('../../src/lib/db/public-community-reader');
    expect(await getPublicCommunityScopedReader(communityId).getPublicDocumentFile(documentId)).toBeNull();
  });

  it('a re-run does not file twice, and two at once file once', async () => {
    const id = await sendAndSign();
    const sub = await submissionRow(id);
    const first = sub.linkedDocumentId!;

    expect(await fileSignedRecord(communityId, id)).toEqual({ filed: true, documentId: first });
    await expect(finalizeSubmission(communityId, id, { userId: senderId })).rejects.toThrow(/already complete/);
    expect(await liveDocumentsAt(sub.signedDocumentPath!)).toHaveLength(1);

    // Unfile it, then race two filings.
    await state.sqlClient`update esign_submissions set linked_document_id = null where id = ${id}`;
    await state.sqlClient`update documents set deleted_at = now() where id = ${first}`;
    const [a, b] = await Promise.all([fileSignedRecord(communityId, id), fileSignedRecord(communityId, id)]);
    expect(a).toEqual(b);
    const live = await liveDocumentsAt(sub.signedDocumentPath!);
    expect(live).toHaveLength(1);
    expect(live[0]!.id).toBe((await submissionRow(id)).linkedDocumentId);
  });

  it('a filing failure leaves the request complete, is recorded, and the retry files it', async () => {
    await failFiling('before', true);
    const id = await sendAndSign(`Fail before ${state.runSuffix} once`);
    await failFiling('before', false);
    const sub = await submissionRow(id);
    expect(sub.status).toBe('completed');
    expect(sub.linkedDocumentId).toBeNull();
    expect(await eventTypes(id)).toContain('filing_failed');
    expect(await liveDocumentsAt(sub.signedDocumentPath!)).toHaveLength(0);

    await expect(finalizeSubmission(communityId, id, { userId: senderId })).resolves.toEqual({ status: 'completed' });
    const after = await submissionRow(id);
    expect(after.linkedDocumentId).not.toBeNull();
    expect(await liveDocumentsAt(sub.signedDocumentPath!)).toHaveLength(1);
  });

  it('a retry that fails again says so and leaves no document behind', async () => {
    await failFiling('before', true);
    const id = await sendAndSign(`Fail before ${state.runSuffix} twice`);
    await expect(finalizeSubmission(communityId, id, { userId: senderId })).rejects.toThrow(/couldn't file/);
    await failFiling('before', false);
    const sub = await submissionRow(id);
    expect(sub.linkedDocumentId).toBeNull();
    expect(await liveDocumentsAt(sub.signedDocumentPath!)).toHaveLength(0);
  });

  it('a failure after the document was written is adopted by the retry, not filed twice', async () => {
    await failFiling('after', true);
    const id = await sendAndSign(`Fail after ${state.runSuffix}`);
    await failFiling('after', false);
    const sub = await submissionRow(id);
    expect(sub.linkedDocumentId).toBeNull();
    const orphans = await liveDocumentsAt(sub.signedDocumentPath!);
    expect(orphans).toHaveLength(1);
    expect(orphans[0]!.postedAt).toBeNull();

    await finalizeSubmission(communityId, id, { userId: senderId });
    const live = await liveDocumentsAt(sub.signedDocumentPath!);
    expect(live.map((d) => d.id)).toEqual([orphans[0]!.id]);
    expect((await submissionRow(id)).linkedDocumentId).toBe(orphans[0]!.id);
  });
});
