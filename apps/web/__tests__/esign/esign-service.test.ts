import { vi, describe, it, expect, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mocks — these are created before any imports run
// ---------------------------------------------------------------------------

const {
  createScopedClientMock,
  createAdminClientMock,
  createUnscopedClientMock,
  logAuditEventMock,
  createPresignedDownloadUrlMock,
  esignTemplatesTable,
  esignSubmissionsTable,
  esignSignersTable,
  esignEventsTable,
  esignConsentTable,
  communitiesTable,
  usersTable,
  userRolesTable,
  sendBulkEmailMock,
  flattenSignedPdfMock,
  computeDocumentHashMock,
  uploadSignedDocumentMock,
  sendEmailMock,
  esignReminderEmailMock,
  esignInvitationEmailMock,
  updateEmailMock,
  eqMock,
  andMock,
  isNullMock,
  inMock,
  ltMock,
  orMock,
  gteMock,
  inArrayMock,
  sqlMock,
  gtMock,
} = vi.hoisted(() => ({
  createScopedClientMock: vi.fn(),
  createAdminClientMock: vi.fn(),
  createUnscopedClientMock: vi.fn(),
  logAuditEventMock: vi.fn(),
  createPresignedDownloadUrlMock: vi.fn(),
  esignTemplatesTable: {
    id: Symbol('templates.id'),
    communityId: Symbol('templates.communityId'),
    status: Symbol('templates.status'),
    templateType: Symbol('templates.templateType'),
  },
  esignSubmissionsTable: {
    id: Symbol('submissions.id'),
    communityId: Symbol('submissions.communityId'),
    status: Symbol('submissions.status'),
    submissionId: Symbol('submissions.submissionId'),
  },
  esignSignersTable: {
    id: Symbol('signers.id'),
    communityId: Symbol('signers.communityId'),
    submissionId: Symbol('signers.submissionId'),
    sortOrder: Symbol('signers.sortOrder'),
    deletedAt: Symbol('signers.deletedAt'),
    status: Symbol('signers.status'),
    name: Symbol('signers.name'),
    slug: Symbol('signers.slug'),
    reminderCount: Symbol('signers.reminderCount'),
  },
  esignEventsTable: {
    submissionId: Symbol('events.submissionId'),
  },
  esignConsentTable: {
    userId: Symbol('consent.userId'),
    revokedAt: Symbol('consent.revokedAt'),
  },
  communitiesTable: { id: Symbol('communities.id'), name: Symbol('communities.name') },
  usersTable: { id: Symbol('users.id'), fullName: Symbol('users.fullName') },
  userRolesTable: { userId: Symbol('roles.userId'), role: Symbol('roles.role') },
  sendBulkEmailMock: vi.fn(),
  flattenSignedPdfMock: vi.fn(),
  computeDocumentHashMock: vi.fn(),
  uploadSignedDocumentMock: vi.fn(),
  sendEmailMock: vi.fn(),
  esignReminderEmailMock: vi.fn(() => ({ type: 'EsignReminderEmail' })),
  esignInvitationEmailMock: vi.fn(() => ({ type: 'EsignInvitationEmail' })),
  updateEmailMock: vi.fn((..._args: unknown[]) => ({ type: 'EsignUpdateEmail' })),
  eqMock: vi.fn((...args: unknown[]) => ({ type: 'eq', args })),
  andMock: vi.fn((...args: unknown[]) => ({ type: 'and', args })),
  isNullMock: vi.fn((...args: unknown[]) => ({ type: 'isNull', args })),
  inMock: vi.fn((...args: unknown[]) => ({ type: 'in', args })),
  ltMock: vi.fn((...args: unknown[]) => ({ type: 'lt', args })),
  orMock: vi.fn((...args: unknown[]) => ({ type: 'or', args })),
  gteMock: vi.fn((...args: unknown[]) => ({ type: 'gte', args })),
  inArrayMock: vi.fn((...args: unknown[]) => ({ type: 'inArray', args })),
  gtMock: vi.fn((...args: unknown[]) => ({ type: 'gt', args })),
  sqlMock: vi.fn((strings: TemplateStringsArray) => ({ type: 'sql', text: strings.join('?') })),
}));

vi.mock('@propertypro/db', () => ({
  createScopedClient: createScopedClientMock,
  createPresignedDownloadUrl: createPresignedDownloadUrlMock,
  esignTemplates: esignTemplatesTable,
  esignSubmissions: esignSubmissionsTable,
  esignSigners: esignSignersTable,
  esignEvents: esignEventsTable,
  esignConsent: esignConsentTable,
  communities: communitiesTable,
  users: usersTable,
  userRoles: userRolesTable,
  logAuditEvent: logAuditEventMock,
}));

vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminTypedClient: createAdminClientMock,
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: createUnscopedClientMock,
}));

vi.mock('@propertypro/db/filters', () => ({
  eq: eqMock,
  and: andMock,
  isNull: isNullMock,
  lt: ltMock,
  or: orMock,
  gte: gteMock,
  inArray: inArrayMock,
  gt: gtMock,
  sql: sqlMock,
}));

vi.mock('../../src/lib/services/esign-pdf-service', () => ({
  flattenSignedPdf: flattenSignedPdfMock,
  computeDocumentHash: computeDocumentHashMock,
  uploadSignedDocument: uploadSignedDocumentMock,
  canEmbedPng: vi.fn(async () => true),
  findUnsupportedCharacters: vi.fn(async () => []),
}));

vi.mock('@propertypro/email', () => ({
  sendEmail: sendEmailMock,
  sendBulkEmail: sendBulkEmailMock,
  EsignUpdateEmail: updateEmailMock,
  EsignCompletedEmail: vi.fn(() => ({ type: 'EsignCompletedEmail' })),
  EsignReminderEmail: esignReminderEmailMock,
  EsignInvitationEmail: esignInvitationEmailMock,
}));

import type { EsignFieldsSchema } from '@propertypro/shared';
import {
  createTemplate,
  listTemplates,
  getTemplate,
  updateTemplate,
  archiveTemplate,
  cloneTemplate,
  createSubmission,
  getSubmission,
  hasAnyEsignRequest,
  cancelSubmission,
  sendReminder,
  submitSignature,
  getSignerContext,
  declineSigning,
  getConsentStatus,
  revokeConsent,
} from '../../src/lib/services/esign-service';
import { ESIGN_CONSENT_VERSION } from '@propertypro/shared';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Rows are declared as `Record<string, unknown>` rather than inferred from the
 * seed literal: individual tests reassign these members with differently
 * shaped rows, and an inferred `{ id; communityId }` row type would pin the
 * seed's shape onto every later assignment.
 */
type ScopedRow = Record<string, unknown>;


/**
 * The client a transaction callback receives: its own object, not the scoped
 * client, whose methods forward to the scoped mock at call time. A test still
 * reads every write off the mock, and `txWrites` lists the ones that went
 * through the transaction, so a write that should have committed with its
 * siblings but used the scoped client is visible.
 */
function transactionClientFor(scoped: object): object {
  const target = scoped as Record<string, unknown>;
  const writes: Array<{ method: string; table: unknown }> = [];
  target.txWrites = writes;
  const tx: Record<string, unknown> = {};
  for (const method of ['update', 'insert', 'selectFrom']) {
    tx[method] = (...args: unknown[]) => {
      writes.push({ method, table: args[0] });
      return (target[method] as (...a: unknown[]) => unknown)(...args);
    };
  }
  // The audit row is written through the transaction, so it commits or rolls back with the change.
  tx.logAudit = (params: Record<string, unknown>) => {
    writes.push({ method: 'logAudit', table: undefined });
    return logAuditEventMock({ ...params, communityId: 1 });
  };
  return tx;
}

/** What went through the transaction's own client, as `method table` pairs. */
function txWritesOf(scoped: object): Array<{ method: string; table: unknown }> {
  return (scoped as { txWrites?: Array<{ method: string; table: unknown }> }).txWrites ?? [];
}

/** The scoped client's transaction hands the callback a client of its own over the same tables. */
function withTx<T extends object>(scoped: T): T & { transaction: <R>(fn: (tx: unknown) => Promise<R>) => Promise<R> } {
  const tx = transactionClientFor(scoped);
  return Object.assign(scoped, {
    transaction: <R,>(fn: (tx: unknown) => Promise<R>) => fn(tx),
  });
}

function makeScopedMock(overrides: Record<string, unknown> = {}) {
  // The transaction callback gets a client of its own that forwards to this
  // mock, so a test asserts on `update`/`insert` calls whether or not the code
  // opened a transaction, and `txWritesOf` says which went through one.
  const self: { current: object | null } = { current: null };
  const scoped = {
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(transactionClientFor(self.current!))),
    insert: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    selectFrom: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    update: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    ...overrides,
  };
  self.current = scoped;
  return scoped;
}

/** A 1x1 PNG, the smallest value the server accepts as a signature image. */
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function validFieldsSchema(extra: Partial<EsignFieldsSchema> = {}): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: ['signer'],
    fields: [
      {
        id: 'f1',
        type: 'signature',
        signerRole: 'signer',
        page: 0,
        x: 10,
        y: 20,
        width: 30,
        height: 5,
        required: true,
      },
    ],
    ...extra,
  };
}

/** One signature field per role: every signer needs somewhere to sign, and roles are unique. */
function schemaForRoles(roles: string[]): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: roles,
    fields: roles.map((role, i) => ({
      id: `f-${role}`,
      type: 'signature' as const,
      signerRole: role,
      page: 0,
      x: 10,
      y: 10 + i * 10,
      width: 30,
      height: 5,
      required: true,
    })),
  };
}

function makeReminderSigner(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    communityId: 1,
    submissionId: 10,
    email: 'a@test.com',
    name: 'Alice',
    role: 'signer',
    sortOrder: 0,
    status: 'pending',
    slug: 'slug-1',
    reminderCount: 0,
    lastReminderAt: null,
    ...overrides,
  };
}

function makeReminderSubmission(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    communityId: 1,
    templateId: 3,
    externalId: 'sub-ext',
    status: 'pending',
    signingOrder: 'parallel',
    expiresAt: null,
    completedAt: null,
    signedDocumentPath: null,
    messageSubject: null,
    messageBody: null,
    createdBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeReminderTemplate(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    communityId: 1,
    name: 'Proxy Form',
    sourceDocumentPath: 'communities/1/esign-templates/proxy.pdf',
    fieldsSchema: validFieldsSchema(),
    templateType: 'custom',
    ...overrides,
  };
}

function queueReminderSelects(
  scoped: { selectFrom: ReturnType<typeof vi.fn>; update?: ReturnType<typeof vi.fn> },
  {
    signer = makeReminderSigner(),
    submission = makeReminderSubmission(),
    signers = [signer],
    template = makeReminderTemplate(),
  }: {
    signer?: Record<string, unknown>;
    submission?: Record<string, unknown>;
    signers?: Record<string, unknown>[];
    template?: Record<string, unknown>;
  } = {},
): void {
  let callCount = 0;
  // The first write takes the reminder, and answers with the count it made.
  scoped.update = vi.fn(async () => [{ id: signer.id, reminderCount: Number(signer.reminderCount) + 1 }]);
  scoped.selectFrom = vi.fn(async (table: unknown) => {
    // Who a reply reaches and which community this is: read by the email, not by the lookups above.
    if (table === communitiesTable) return [{ id: 1, name: 'Sunset Condos', timezone: 'America/New_York' }];
    if (table === userRolesTable) return [{ userId: 'user-1', role: 'root_manager' }];
    if (table === usersTable) return [{ id: 'user-1', fullName: 'Jane Admin', email: 'jane@test.com' }];
    callCount++;
    if (callCount === 1) return [signer];
    if (callCount === 2) return [submission];
    if (callCount === 3) return signers;
    if (callCount === 4) return [];
    if (callCount === 5) return [template];
    return [];
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('esign-service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logAuditEventMock.mockResolvedValue(undefined);
    sendEmailMock.mockResolvedValue({ id: 'email-1' });
    sendBulkEmailMock.mockImplementation(async (requests: unknown[]) => ({
      results: requests.map(() => ({ success: true, id: 'email-1' })),
      successCount: requests.length,
      failureCount: 0,
    }));
  });

  // =========================================================================
  // validateFieldsSchema (tested via createTemplate / updateTemplate)
  // =========================================================================

  describe('field schema validation (via createTemplate)', () => {
    it('rejects unsupported schema version', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = { ...validFieldsSchema(), version: 2 as unknown as 1 };

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('Unsupported fields schema version');
    });

    it('rejects fields with x outside 0-100', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.x = -5;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('x/y must be between 0 and 100');
    });

    it('rejects fields with x > 100', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.x = 101;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('x/y must be between 0 and 100');
    });

    it('rejects fields with y outside 0-100', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.y = 150;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('x/y must be between 0 and 100');
    });

    it('rejects fields with width <= 0', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.width = 0;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('width/height must be between 0 and 100');
    });

    it('rejects fields with height <= 0', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.height = -1;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('width/height must be between 0 and 100');
    });

    it('rejects fields with width > 100', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.width = 101;

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('width/height must be between 0 and 100');
    });

    it('rejects fields extending beyond page bounds (x + width > 100)', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.x = 80;
      schema.fields[0]!.width = 30; // 80 + 30 = 110 > 100

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('field extends beyond page bounds');
    });

    it('rejects fields extending beyond page bounds (y + height > 100)', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.y = 96;
      schema.fields[0]!.height = 5; // 96 + 5 = 101 > 100

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('field extends beyond page bounds');
    });

    it('rejects fields with invalid signerRole', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.signerRole = 'nonexistent_role';

      await expect(
        createTemplate(1, 'user-1', {
          name: 'Test',
          templateType: 'custom',
          sourceDocumentPath: 'test.pdf',
          fieldsSchema: schema,
        }),
      ).rejects.toThrow('signerRole "nonexistent_role" not in template roles');
    });

    it('accepts a valid schema', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createTemplate(1, 'user-1', {
        name: 'Test',
        templateType: 'custom',
        sourceDocumentPath: 'test.pdf',
        fieldsSchema: validFieldsSchema(),
      });

      expect(scoped.insert).toHaveBeenCalled();
      expect(logAuditEventMock).toHaveBeenCalled();
    });

    it('accepts edge-case field at exact boundary (x=0, y=0, width=100, height=100)', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const schema = validFieldsSchema();
      schema.fields[0]!.x = 0;
      schema.fields[0]!.y = 0;
      schema.fields[0]!.width = 100;
      schema.fields[0]!.height = 100;

      await createTemplate(1, 'user-1', {
        name: 'Full Page',
        templateType: 'custom',
        sourceDocumentPath: 'test.pdf',
        fieldsSchema: schema,
      });

      expect(scoped.insert).toHaveBeenCalled();
    });

    it('validates schema during updateTemplate when fieldsSchema is provided', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: validFieldsSchema(),
        status: 'active',
        name: 'Existing',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const badSchema = validFieldsSchema();
      badSchema.fields[0]!.x = -10;

      await expect(
        updateTemplate(1, 'user-1', 1, { fieldsSchema: badSchema }),
      ).rejects.toThrow('x/y must be between 0 and 100');
    });
  });

  // =========================================================================
  // Slug generation (tested indirectly via createSubmission)
  // =========================================================================

  describe('signing slug generation (via createSubmission)', () => {
    it('generates slug for each signer that is set in the insert call', async () => {
      const insertedValues: unknown[] = [];

      const scoped = {
        selectFrom: vi.fn(async () => [
          {
            id: 1,
            communityId: 1,
            fieldsSchema: validFieldsSchema(),
            sourceDocumentPath: 'test.pdf',
            status: 'active',
            name: 'Template',
          },
        ]),
        insert: vi.fn(async (_table: unknown, data: unknown) => {
          insertedValues.push(data);
          // Batch signer insert receives an array; return each row
          if (Array.isArray(data)) {
            return data.map((item: Record<string, unknown>, i: number) => ({
              id: i + 1,
              communityId: 1,
              ...item,
            }));
          }
          return [{ id: insertedValues.length, communityId: 1, ...(data as Record<string, unknown>) }];
        }),
        update: vi.fn(async () => []),
      };
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: false,
      });

      // The second insert call is for the signer batch (first is submission)
      // data is an array of signer objects; find the one with a slug
      const signerBatch = insertedValues.find(
        (v) => Array.isArray(v) && v.length > 0 && typeof (v as Record<string, unknown>[])[0]?.slug === 'string',
      ) as Record<string, unknown>[] | undefined;
      expect(signerBatch).toBeDefined();

      const slug = signerBatch![0]!.slug as string;
      // Slug should be 64 hex characters (two UUIDs with dashes removed: 32 + 32)
      expect(slug).toHaveLength(64);
      expect(slug).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  // =========================================================================
  // Template CRUD
  // =========================================================================

  describe('createTemplate', () => {
    it('inserts into esignTemplates and logs audit event', async () => {
      const scoped = makeScopedMock({ name: 'New Template' });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await createTemplate(1, 'user-1', {
        name: 'New Template',
        templateType: 'proxy',
        sourceDocumentPath: 'docs/proxy.pdf',
        fieldsSchema: validFieldsSchema(),
      });

      expect(scoped.insert).toHaveBeenCalledTimes(1);
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          action: 'esign_template_created',
          resourceType: 'esign_template',
          communityId: 1,
        }),
      );
      expect(result).toBeDefined();
      expect(result.name).toBe('New Template');
    });
  });

  describe('listTemplates', () => {
    it('returns all templates when no filters given', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => [
        { id: 1, communityId: 1 },
        { id: 2, communityId: 1 },
      ]);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await listTemplates(1);
      expect(result).toHaveLength(2);
      expect(scoped.selectFrom).toHaveBeenCalledWith(
        esignTemplatesTable,
        {},
        undefined,
      );
    });

    it('applies status filter', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await listTemplates(1, { status: 'active' });

      expect(eqMock).toHaveBeenCalledWith(esignTemplatesTable.status, 'active');
    });

    it('applies type filter', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await listTemplates(1, { type: 'proxy' });

      expect(eqMock).toHaveBeenCalledWith(esignTemplatesTable.templateType, 'proxy');
    });
  });

  describe('getTemplate', () => {
    it('returns the template when found', async () => {
      const scoped = makeScopedMock({ name: 'Found Template' });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await getTemplate(1, 1);
      expect(result.name).toBe('Found Template');
    });

    it('throws NotFoundError when template not found', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(getTemplate(1, 999)).rejects.toThrow('Template not found');
    });
  });

  describe('archiveTemplate', () => {
    it('updates status to archived and logs audit event', async () => {
      const scoped = makeScopedMock({ status: 'active' });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await archiveTemplate(1, 'user-1', 1);

      expect(scoped.update).toHaveBeenCalledWith(
        esignTemplatesTable,
        expect.objectContaining({ status: 'archived' }),
        expect.anything(),
      );
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_template_archived' }),
      );
    });
  });

  describe('cloneTemplate', () => {
    it('creates a new template with the new name', async () => {
      const scoped = makeScopedMock({
        name: 'Cloned',
        description: 'Source desc',
        sourceDocumentPath: 'path.pdf',
        templateType: 'custom',
        fieldsSchema: validFieldsSchema(),
        status: 'active',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await cloneTemplate(1, 'user-1', 1, 'Cloned');
      expect(result).toBeDefined();
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'esign_template_cloned',
          metadata: expect.objectContaining({ sourceTemplateId: 1 }),
        }),
      );
    });
  });

  // =========================================================================
  // Submission lifecycle
  // =========================================================================

  describe('createSubmission', () => {
    it('rejects if template has no field definitions', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: null,
        sourceDocumentPath: 'test.pdf',
        status: 'active',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(
        createSubmission(1, 'user-1', {
          templateId: 1,
          signers: [{ email: 'a@test.com', name: 'A', role: 'signer', sortOrder: 0 }],
          signingOrder: 'parallel',
          sendEmail: false,
        }),
      ).rejects.toThrow('Template has no field definitions');
    });

    it('rejects signer with role not defined in template', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: validFieldsSchema(),
        sourceDocumentPath: 'test.pdf',
        status: 'active',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(
        createSubmission(1, 'user-1', {
          templateId: 1,
          signers: [{ email: 'a@test.com', name: 'A', role: 'bad_role', sortOrder: 0 }],
          signingOrder: 'parallel',
          sendEmail: false,
        }),
      ).rejects.toThrow('Signer role "bad_role" not defined in template');
    });

    it('rejects templates without a source PDF', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: validFieldsSchema(),
        sourceDocumentPath: null,
        status: 'active',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(
        createSubmission(1, 'user-1', {
          templateId: 1,
          signers: [{ email: 'a@test.com', name: 'A', role: 'signer', sortOrder: 0 }],
          signingOrder: 'parallel',
          sendEmail: false,
        }),
      ).rejects.toThrow('Template must have a source PDF before it can be sent for signing');
    });

    it('creates submission, signers, and event on success', async () => {
      const insertCalls: unknown[] = [];
      const scoped = {
        selectFrom: vi.fn(async () => [
          {
            id: 1,
            communityId: 1,
            fieldsSchema: schemaForRoles(['signer', 'witness']),
            sourceDocumentPath: 'test.pdf',
            status: 'active',
            name: 'Template',
          },
        ]),
        insert: vi.fn(async (_table: unknown, data: unknown) => {
          insertCalls.push(data);
          // Batch signer insert receives an array; return each row
          if (Array.isArray(data)) {
            return data.map((item: Record<string, unknown>, i: number) => ({
              id: i + 1,
              communityId: 1,
              ...item,
            }));
          }
          return [{ id: insertCalls.length, communityId: 1, ...(data as Record<string, unknown>) }];
        }),
        update: vi.fn(async () => []),
      };
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
          { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 1 },
        ],
        signingOrder: 'sequential',
        sendEmail: false,
      });

      expect(result.submission).toBeDefined();
      expect(result.signers).toHaveLength(2);
      // 1 submission + 1 batch signers insert + 1 event = 3 inserts
      expect(scoped.insert).toHaveBeenCalledTimes(3);
      expect(logAuditEventMock).toHaveBeenCalled();
    });

    it('stores addresses lowercased and the code requirement, and records the requirement on the created event', async () => {
      const insertCalls: Array<{ table: unknown; data: unknown }> = [];
      const scoped = {
        selectFrom: vi.fn(async () => [
          { id: 1, communityId: 1, fieldsSchema: schemaForRoles(['signer']), sourceDocumentPath: 'test.pdf', status: 'active', name: 'Template' },
        ]),
        insert: vi.fn(async (table: unknown, data: unknown) => {
          insertCalls.push({ table, data });
          if (Array.isArray(data)) return data.map((item, i) => ({ id: i + 1, communityId: 1, ...(item as object) }));
          return [{ id: insertCalls.length, communityId: 1, ...(data as object) }];
        }),
        update: vi.fn(async () => []),
      };
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [{ email: '  Alice@Test.COM ', name: 'Alice', role: 'signer', sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: false,
        requireCode: true,
      });

      const submissionRow = insertCalls.find((c) => c.table === esignSubmissionsTable)?.data as Record<string, unknown>;
      const signerRows = insertCalls.find((c) => c.table === esignSignersTable)?.data as Array<Record<string, unknown>>;
      const created = insertCalls.find((c) => c.table === esignEventsTable)?.data as Record<string, unknown>;
      expect(submissionRow.requireCode).toBe(true);
      expect(signerRows[0]?.email).toBe('alice@test.com');
      expect(created.eventData).toMatchObject({ requireCode: true, signerCount: 1 });
    });

    it('records the starter form a request sent on its created event, and nothing for one that sent none', async () => {
      const insertCalls: Array<{ table: unknown; data: unknown }> = [];
      const scoped = {
        selectFrom: vi.fn(async () => []),
        insert: vi.fn(async (table: unknown, data: unknown) => {
          insertCalls.push({ table, data });
          if (Array.isArray(data)) return data.map((item, i) => ({ id: i + 1, communityId: 1, ...(item as object) }));
          return [{ id: insertCalls.length, communityId: 1, ...(data as object) }];
        }),
        update: vi.fn(async () => []),
      };
      createScopedClientMock.mockReturnValue(withTx(scoped));
      const starter = {
        key: 'pet-registration',
        code: 'PET-1',
        communityType: 'condo_718',
        fingerprint: '3FD68168',
        termsVersion: '2026-12-08',
        unit: '304',
        details: {},
      };
      const document = { name: 'Pet registration', sourceDocumentPath: 'communities/1/esign-starters/a.pdf', fieldsSchema: schemaForRoles(['resident']) };
      const signers = [{ email: 'maria@test.com', name: 'Maria', role: 'resident', sortOrder: 0 }];

      await createSubmission(1, 'user-1', { document, starter, signers, signingOrder: 'parallel', sendEmail: false });
      await createSubmission(1, 'user-1', { document, signers, signingOrder: 'parallel', sendEmail: false });

      const [withStarter, without] = insertCalls.filter((c) => c.table === esignEventsTable).map((c) => c.data as Record<string, unknown>);
      expect(withStarter!.eventData).toMatchObject({ templateName: 'Pet registration', starter });
      expect(without!.eventData).not.toHaveProperty('starter');
      // The audit row names the terms the sender agreed to; a request with no starter form names none.
      const audits = logAuditEventMock.mock.calls
        .map((call) => call[0] as { action: string; metadata: Record<string, unknown> })
        .filter((entry) => entry.action === 'esign_submission_created');
      expect(audits.map((entry) => entry.metadata.starterTermsVersion)).toEqual(['2026-12-08', undefined]);
    });

    it('asks for no code unless the sender said so', async () => {
      const insertCalls: Array<{ table: unknown; data: unknown }> = [];
      const scoped = {
        selectFrom: vi.fn(async () => [
          { id: 1, communityId: 1, fieldsSchema: schemaForRoles(['signer']), sourceDocumentPath: 'test.pdf', status: 'active', name: 'Template' },
        ]),
        insert: vi.fn(async (table: unknown, data: unknown) => {
          insertCalls.push({ table, data });
          if (Array.isArray(data)) return data.map((item, i) => ({ id: i + 1, communityId: 1, ...(item as object) }));
          return [{ id: insertCalls.length, communityId: 1, ...(data as object) }];
        }),
        update: vi.fn(async () => []),
      };
      createScopedClientMock.mockReturnValue(withTx(scoped));
      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [{ email: 'a@test.com', name: 'A', role: 'signer', sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: false,
      });
      const submissionRow = insertCalls.find((c) => c.table === esignSubmissionsTable)?.data as Record<string, unknown>;
      expect(submissionRow.requireCode).toBe(false);
    });
  });

  // =========================================================================
  // createSubmission — invitation emails
  // =========================================================================

  describe('createSubmission - invitation emails', () => {
    function makeSubmissionScoped(
      roles: string[] = ['signer'],
      who: { fullName: string | null; email: string } | null = { fullName: 'Jane Admin', email: 'jane@test.com' },
    ) {
      const insertCalls: unknown[] = [];
      return {
        selectFrom: vi.fn(async (table: unknown) => {
          if (table === userRolesTable) return who ? [{ userId: 'user-1', role: 'root_manager' }] : [];
          if (table === usersTable) return who ? [{ id: 'user-1', ...who }] : [];
          if (table === communitiesTable) return [{ id: 1, name: 'Sunset Condos', timezone: null }];
          return [
            {
              id: 1,
              communityId: 1,
              fieldsSchema: schemaForRoles(roles),
              sourceDocumentPath: 'test.pdf',
              status: 'active',
              name: 'Proxy Form',
            },
          ];
        }),
        insert: vi.fn(async (_table: unknown, data: unknown) => {
          insertCalls.push(data);
          if (Array.isArray(data)) {
            return data.map((item: Record<string, unknown>, i: number) => ({
              id: i + 1,
              communityId: 1,
              ...item,
            }));
          }
          return [{ id: insertCalls.length, communityId: 1, externalId: 'sub-ext-1', ...(data as Record<string, unknown>) }];
        }),
        update: vi.fn(async () => []),
        _insertCalls: insertCalls,
      };
    }

    /** The messages handed to the one batch call, in order. */
    function sentBatch(): Array<{ to: string; subject: string; category: string; replyTo?: string }> {
      expect(sendBulkEmailMock).toHaveBeenCalledTimes(1);
      return sendBulkEmailMock.mock.calls[0]![0] as never;
    }

    it('sends invitation emails when sendEmail=true', async () => {
      const scoped = makeSubmissionScoped();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      expect(sendBulkEmailMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            to: 'a@test.com',
            subject: 'Signature requested: Proxy Form',
            category: 'transactional',
            replyTo: 'jane@test.com',
          }),
        ],
        { partial: true },
      );
      expect(esignInvitationEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          branding: { communityName: 'Sunset Condos' },
          signerName: 'Alice',
          senderName: 'Jane Admin',
          documentName: 'Proxy Form',
          contact: { name: 'Jane Admin', email: 'jane@test.com' },
        }),
      );
      expect(result.delivery).toEqual({ requested: true, sent: 1, waiting: 0, failed: [] });
      expect(result.replayed).toBe(false);
    });

    function invitationSignersBySigner(): Map<string, unknown> {
      return new Map(
        esignInvitationEmailMock.mock.calls
          .map((call) => (call as unknown[])[0] as { signerName: string; signers: unknown })
          .map((props) => [props.signerName, props.signers] as const),
      );
    }

    it('sequential: only the signer whose turn it is is invited, and the rest are counted as waiting', async () => {
      const scoped = makeSubmissionScoped(['signer', 'witness', 'third']);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 1 },
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
          { email: 'nameless@test.com', name: '', role: 'third', sortOrder: 2 },
        ],
        signingOrder: 'sequential',
        sendEmail: true,
      });

      const batch = sentBatch();
      expect(batch.map((message) => message.to)).toEqual(['a@test.com']);
      expect(batch[0]!.category).toBe('transactional');
      expect(result.delivery).toEqual({ requested: true, sent: 1, waiting: 2, failed: [] });

      const bySigner = invitationSignersBySigner();
      expect(bySigner.get('Alice')).toEqual([
        { name: 'Alice', role: 'Signer', status: 'awaiting_you' },
        { name: 'Bob', role: 'Witness', status: 'pending' },
        // Nameless signer: shown by role, never by email address.
        { name: 'Third', role: 'Third', status: 'pending' },
      ]);
      // No other signer's email address reaches anyone's email.
      expect(JSON.stringify(bySigner.get('Alice'))).not.toContain('@test.com');
    });

    it('parallel: every recipient reads their own row as "Awaiting you"', async () => {
      const scoped = makeSubmissionScoped(['signer', 'witness']);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
          { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 1 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      const bySigner = invitationSignersBySigner();
      expect(bySigner.get('Alice')).toEqual([
        { name: 'Alice', role: 'Signer', status: 'awaiting_you' },
        { name: 'Bob', role: 'Witness', status: 'pending' },
      ]);
      expect(bySigner.get('Bob')).toEqual([
        { name: 'Alice', role: 'Signer', status: 'pending' },
        { name: 'Bob', role: 'Witness', status: 'awaiting_you' },
      ]);
    });

    it('does NOT send emails when sendEmail=false', async () => {
      const scoped = makeSubmissionScoped();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: false,
      });

      expect(sendBulkEmailMock).not.toHaveBeenCalled();
      expect(result.delivery).toEqual({ requested: false, sent: 0, waiting: 0, failed: [] });
    });

    it('email failure does not abort submission creation, and names who was not emailed', async () => {
      const scoped = makeSubmissionScoped();
      createScopedClientMock.mockReturnValue(withTx(scoped));
      sendBulkEmailMock.mockRejectedValueOnce(new Error('smtp down'));

      const result = await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      // Submission still succeeds despite email failure
      expect(result.submission).toBeDefined();
      expect(result.signers).toHaveLength(1);
      expect(logAuditEventMock).toHaveBeenCalled();
      expect(result.delivery).toEqual({
        requested: true,
        sent: 0,
        waiting: 0,
        failed: [{ signerId: 1, name: 'Alice' }],
      });
    });

    it('falls back to email when signer name is empty', async () => {
      const scoped = makeSubmissionScoped();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: '', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      expect(esignInvitationEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          signerName: 'a@test.com',
        }),
      );
    });

    it('falls back to email when sender fullName is null', async () => {
      const scoped = makeSubmissionScoped(['signer'], { fullName: null, email: 'jane@test.com' });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      expect(esignInvitationEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          senderName: 'jane@test.com',
        }),
      );
    });
  });

  describe('hasAnyEsignRequest', () => {
    it('is true when one request exists, reading one row and no more', async () => {
      const limit = vi.fn(async () => [{ id: 4 }]);
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(() => ({ limit })) as never;
      createScopedClientMock.mockReturnValue(withTx(scoped));
      await expect(hasAnyEsignRequest(1)).resolves.toBe(true);
      expect(limit).toHaveBeenCalledWith(1);
    });

    it('is false when the community has never sent one', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(() => ({ limit: async () => [] })) as never;
      createScopedClientMock.mockReturnValue(withTx(scoped));
      await expect(hasAnyEsignRequest(1)).resolves.toBe(false);
    });
  });

  describe('getSubmission', () => {
    it('throws NotFoundError when submission not found', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(getSubmission(1, 999)).rejects.toThrow('We could not find this request.');
    });

    it('returns submission, signers, and events', async () => {
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        if (callCount === 1) return [{ id: 1, communityId: 1, status: 'pending' }]; // submission
        if (callCount === 2) return [{ id: 10, communityId: 1 }]; // signers
        return [{ id: 20, communityId: 1, eventType: 'created' }]; // events
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await getSubmission(1, 1);
      expect(result.submission).toBeDefined();
      expect(result.signers).toHaveLength(1);
      expect(result.events).toHaveLength(1);
    });
  });

  describe('cancelSubmission', () => {
    it('throws if submission is not pending', async () => {
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        if (callCount === 1) return [{ id: 1, communityId: 1, status: 'completed' }];
        return [];
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(cancelSubmission(1, 'user-1', 1)).rejects.toThrow(
        'can be canceled',
      );
    });

    it('updates status to cancelled and logs event', async () => {
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        if (callCount === 1) return [{ id: 1, communityId: 1, status: 'pending' }];
        if (callCount === 2) return []; // signers
        return []; // events
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await cancelSubmission(1, 'user-1', 1);

      expect(scoped.update).toHaveBeenCalledWith(
        esignSubmissionsTable,
        expect.objectContaining({ status: 'cancelled' }),
        expect.anything(),
      );
      expect(scoped.insert).toHaveBeenCalledWith(
        esignEventsTable,
        expect.objectContaining({ eventType: 'cancelled' }),
      );
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_submission_cancelled' }),
      );
      // The status change and its event commit together, through the transaction.
      // The signers are read in the same transaction, after the status change,
      // so nobody can finish between the cancel and the notice.
      expect(txWritesOf(scoped)).toEqual([
        { method: 'update', table: esignSubmissionsTable },
        { method: 'insert', table: esignEventsTable },
        { method: 'logAudit', table: undefined },
        { method: 'selectFrom', table: esignSignersTable },
      ]);
    });
  });

  describe('cancelSubmission — reason and expiry', () => {
    function cancelScope(submission: Record<string, unknown>) {
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        return callCount === 1 ? [{ id: 1, communityId: 1, status: 'pending', ...submission }] : [];
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));
      return scoped;
    }
    const cancelledEvent = (scoped: ReturnType<typeof makeScopedMock>) =>
      scoped.insert.mock.calls.find((call) => (call[1] as { eventType?: string }).eventType === 'cancelled')![1] as {
        eventData: Record<string, unknown>;
      };

    it('records who canceled and why, with the reason cleaned', async () => {
      const scoped = cancelScope({});
      await cancelSubmission(1, 'user-1', 1, null, '  Wrong\u200b   unit\nlisted ');
      expect(cancelledEvent(scoped).eventData).toEqual({ cancelledBy: 'user-1', reason: 'Wrong unit listed' });
    });

    it('records no reason as null, including a reason of nothing visible', async () => {
      const scoped = cancelScope({});
      await cancelSubmission(1, 'user-1', 1, null, '  \u200b  ');
      expect(cancelledEvent(scoped).eventData).toEqual({ cancelledBy: 'user-1', reason: null });
    });

    it('refuses a reason over 1000 characters, and cancels nothing', async () => {
      const scoped = cancelScope({});
      await expect(cancelSubmission(1, 'user-1', 1, null, 'x'.repeat(1001))).rejects.toThrow(/1000/);
      expect(scoped.update).not.toHaveBeenCalled();
    });

    it('can close a request that has run out', async () => {
      const scoped = cancelScope({ expiresAt: new Date('2020-01-01T00:00:00Z') });
      await cancelSubmission(1, 'user-1', 1);
      expect(scoped.update).toHaveBeenCalledWith(
        esignSubmissionsTable,
        expect.objectContaining({ status: 'cancelled' }),
        expect.anything(),
      );
    });

    it('hands the reason to the signers who are told, in the email, and not to a request that is canceled without one', async () => {
      const signers = [{ id: 1, communityId: 1, submissionId: 1, status: 'opened', sortOrder: 0, name: 'A', email: 'a@test.com', slug: 's1' }];
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        if (callCount === 1) return [{ id: 1, communityId: 1, status: 'pending', sendEmail: true, signingOrder: 'parallel' }];
        // getSubmission reads the request, its signers and its events; the
        // transaction then reads the signers again after the status change.
        if (callCount === 2 || callCount === 4) return signers;
        return [];
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));
      sendBulkEmailMock.mockResolvedValue({ results: [{ success: true }], successCount: 1, failureCount: 0 });
      updateEmailMock.mockClear();

      await cancelSubmission(1, 'user-1', 1, null, 'Wrong unit listed');
      expect(updateEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'canceled', audience: 'signer', reason: 'Wrong unit listed' }),
      );

      updateEmailMock.mockClear();
      callCount = 0;
      await cancelSubmission(1, 'user-1', 1);
      expect(updateEmailMock).toHaveBeenCalledTimes(1);
      expect(updateEmailMock.mock.calls[0]![0]).not.toHaveProperty('reason');
    });

    it('is refused when a signer finished first (the conditional update matches nothing)', async () => {
      const scoped = cancelScope({});
      scoped.update = vi.fn(async () => []);
      await expect(cancelSubmission(1, 'user-1', 1, null, 'Changed my mind')).rejects.toThrow('can be canceled');
      expect(scoped.insert).not.toHaveBeenCalledWith(esignEventsTable, expect.objectContaining({ eventType: 'cancelled' }));
    });
  });

  // =========================================================================
  // Reminder limits
  // =========================================================================

  describe('sendReminder', () => {
    it('throws NotFoundError when signer not found', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 10, 999)).rejects.toThrow('Signer not found');
    });

    it('throws when signer status is completed', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ status: 'completed' }),
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 1, 1)).rejects.toThrow(
        'already signed or declined',
      );
    });

    it('throws when signer status is declined', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ status: 'declined' }),
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 1, 1)).rejects.toThrow(
        'already signed or declined',
      );
    });

    it('throws when reminder count >= ESIGN_MAX_REMINDERS (3)', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ reminderCount: 3 }),
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 1, 1)).rejects.toThrow(
        'sent 3 reminders, which is the most allowed',
      );
    });

    it('passes the live signing order: completed signers as signed with their date', async () => {
      const scoped = makeScopedMock();
      const recipient = makeReminderSigner({ id: 2, name: 'Alice', sortOrder: 1, reminderCount: 0 });
      queueReminderSelects(scoped, {
        signer: recipient,
        signers: [
          recipient,
          makeReminderSigner({
            id: 1,
            name: 'Dana',
            email: 'dana@test.com',
            role: 'board_president',
            sortOrder: 0,
            status: 'completed',
            completedAt: new Date('2026-09-16T15:00:00Z'),
          }),
          makeReminderSigner({ id: 3, name: 'Priya', email: 'p@test.com', sortOrder: 2 }),
        ],
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await sendReminder(1, 'user-1', 10, 2);

      expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({ category: 'transactional' }));
      const props = (esignReminderEmailMock.mock.calls[0] as unknown[])[0] as { signers: unknown };
      expect(props.signers).toEqual([
        { name: 'Dana', role: 'Board president', status: 'signed', signedAt: expect.stringMatching(/^Sep 16$/) },
        { name: 'Alice', role: 'Signer', status: 'awaiting_you' },
        { name: 'Priya', role: 'Signer', status: 'pending' },
      ]);
    });

    it('does not speak as a manager who is only standing in for the person who sent the request', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, { submission: makeReminderSubmission({ createdBy: 'someone-who-left' }) });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await sendReminder(1, 'user-1', 10, 1);

      const props = (esignReminderEmailMock.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
      expect(props.senderName).toBeUndefined();
      // A reply still reaches the manager who is here.
      expect(props.contact).toEqual({ name: 'Jane Admin', email: 'jane@test.com' });
      expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({ replyTo: 'jane@test.com' }));
    });

    it('records a reminder only against the link it carried, and says so when that was replaced meanwhile', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ reminderCount: 1 }),
        signers: [makeReminderSigner({ reminderCount: 1 })],
      });
      scoped.update.mockResolvedValueOnce([{ id: 1, reminderCount: 2 }]).mockResolvedValueOnce([]);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 10, 1)).rejects.toThrow('it went to the old address');
      expect(eqMock).toHaveBeenCalledWith(esignSignersTable.slug, makeReminderSigner({}).slug);
      expect(scoped.insert).not.toHaveBeenCalled();
      expect(logAuditEventMock).not.toHaveBeenCalled();
    });

    it('sends nothing when the last reminder was taken after this one was checked', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, { signer: makeReminderSigner({ reminderCount: 2 }) });
      scoped.update.mockResolvedValue([]);
      const queued = scoped.selectFrom;
      let signerReads = 0;
      // The explanation read: the same link, three reminders now counted.
      scoped.selectFrom = vi.fn(async (...args: unknown[]) => {
        if (args[0] === esignSignersTable && ++signerReads === 3) return [makeReminderSigner({ reminderCount: 3 })];
        return queued(...args);
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 10, 1)).rejects.toThrow('which is the most allowed');
      expect(sendEmailMock).not.toHaveBeenCalled();
    });

    it('increments reminder count and logs event on success', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ reminderCount: 1 }),
        signers: [makeReminderSigner({ reminderCount: 1 })],
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await sendReminder(1, 'user-1', 10, 1);

      expect(sendEmailMock).toHaveBeenCalledTimes(1);
      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'a@test.com',
          subject: 'Reminder: Signature needed for Proxy Form',
        }),
      );
      expect(esignReminderEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          branding: expect.objectContaining({ communityName: 'Sunset Condos' }),
          signerName: 'Alice',
          documentName: 'Proxy Form',
          signingUrl: 'http://localhost:3000/sign/sub-ext/slug-1',
          reminderNumber: 2,
          senderName: 'Jane Admin',
          contact: { name: 'Jane Admin', email: 'jane@test.com' },
        }),
      );
      expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({ replyTo: 'jane@test.com' }));
      // Taken before the email, by the database, and only below the cap.
      expect(scoped.update).toHaveBeenNthCalledWith(
        1,
        esignSignersTable,
        { reminderCount: { type: 'sql', text: '? + 1' } },
        expect.anything(),
      );
      expect(ltMock).toHaveBeenCalledWith(esignSignersTable.reminderCount, 3);
      expect(scoped.update.mock.invocationCallOrder[0]).toBeLessThan(sendEmailMock.mock.invocationCallOrder[0]!);
      expect(scoped.update).toHaveBeenNthCalledWith(
        2,
        esignSignersTable,
        { lastReminderAt: expect.any(Date) },
        expect.anything(),
      );
      expect(scoped.insert).toHaveBeenCalledWith(
        esignEventsTable,
        expect.objectContaining({
          eventType: 'reminder_sent',
          eventData: { reminderNumber: 2 },
        }),
      );
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_reminder_sent' }),
      );
    });

    it('allows reminders for opened signers', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ status: 'opened' }),
        signers: [makeReminderSigner({ status: 'opened' })],
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await sendReminder(1, 'user-1', 10, 1);

      expect(scoped.update).toHaveBeenCalled();
    });

    it('gives the reminder back when email delivery fails, and records nothing', async () => {
      const scoped = makeScopedMock();
      queueReminderSelects(scoped);
      createScopedClientMock.mockReturnValue(withTx(scoped));
      sendEmailMock.mockRejectedValueOnce(new Error('smtp down'));

      // The manager sees a plain sentence, never the provider's own wording.
      await expect(sendReminder(1, 'user-1', 10, 1)).rejects.toThrow('The reminder could not be sent');
      expect(scoped.update.mock.calls.map((call) => call[1])).toEqual([
        { reminderCount: { type: 'sql', text: '? + 1' } },
        { reminderCount: { type: 'sql', text: '? - 1' } },
      ]);
      expect(scoped.insert).not.toHaveBeenCalled();
    });

    it('fails when signerId does not belong to the given submissionId (cross-submission)', async () => {
      const scoped = makeScopedMock();
      // The AND filter on (signers.id = signerId AND signers.submissionId = submissionId)
      // returns empty when the signer belongs to a different submission
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(sendReminder(1, 'user-1', 99, 1)).rejects.toThrow('Signer not found');
    });
  });

  // =========================================================================
  // Consent management
  // =========================================================================

  describe('getConsentStatus', () => {
    it('returns no active consent when no rows', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await getConsentStatus(1, 'user-1');
      expect(result.hasActiveConsent).toBe(false);
      expect(result.givenAt).toBeNull();
    });

    it('returns active consent when rows exist', async () => {
      const givenDate = new Date('2026-01-15');
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => [{ id: 1, givenAt: givenDate }]);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      const result = await getConsentStatus(1, 'user-1');
      expect(result.hasActiveConsent).toBe(true);
      expect(result.givenAt).toEqual(givenDate);
    });
  });

  describe('revokeConsent', () => {
    it('updates consent with revokedAt and logs audit event', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await revokeConsent(1, 'user-1');

      expect(scoped.update).toHaveBeenCalledWith(
        esignConsentTable,
        expect.objectContaining({ revokedAt: expect.any(Date) }),
        expect.anything(),
      );
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'esign_consent_revoked',
          resourceType: 'esign_consent',
        }),
      );
    });
  });

  // =========================================================================
  // updateTemplate — audit action fix verification
  // =========================================================================

  describe('updateTemplate', () => {
    it('logs esign_template_updated audit action (not esign_template_created)', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: validFieldsSchema(),
        status: 'active',
        name: 'Existing',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await updateTemplate(1, 'user-1', 1, { name: 'Updated Name' });

      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'esign_template_updated',
          resourceType: 'esign_template',
        }),
      );
    });

    it('passes old and new values to audit event', async () => {
      const scoped = makeScopedMock({
        fieldsSchema: validFieldsSchema(),
        status: 'active',
        name: 'Old Name',
      });
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await updateTemplate(1, 'user-1', 1, { name: 'New Name' });

      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          oldValues: expect.objectContaining({ name: 'Old Name' }),
          newValues: expect.any(Object),
        }),
      );
    });
  });

  // =========================================================================
  // submitSignature — double-sign prevention, atomic guard
  // =========================================================================

  describe('submitSignature', () => {
    it('throws when atomic update returns 0 rows (double-sign race)', async () => {
      // getSignerContext now resolves the signer via createUnscopedClient
      // (Drizzle) rather than the Supabase admin client. Drizzle returns
      // camelCase rows matching the TS schema fields.
      const signerRow = {
        id: 1, communityId: 1, submissionId: 10,
        externalId: 'ext-1', userId: null, email: 'signer@test.com',
        name: 'Signer', role: 'signer', slug: 'test-slug',
        sortOrder: 0, status: 'opened', openedAt: new Date('2026-01-01'),
        completedAt: null, signedValues: null, reminderCount: 0,
        createdAt: new Date('2026-01-01'), deletedAt: null,
      };
      const submissionRow = {
        id: 10, communityId: 1, templateId: 1, externalId: 'sub-ext',
        status: 'pending', signingOrder: 'parallel', sendEmail: true,
        expiresAt: null, completedAt: null, signedDocumentPath: null,
        messageSubject: null, messageBody: null, createdBy: 'user-1',
        createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
        deletedAt: null,
      };
      const templateRow = {
        id: 1, communityId: 1, externalId: 'tpl-ext', name: 'Template',
        description: null, sourceDocumentPath: 'test.pdf',
        templateType: 'custom', fieldsSchema: validFieldsSchema(),
        status: 'active', createdBy: 'user-1', createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'), deletedAt: null,
      };

      function thenable(rows: unknown[]) {
        const promise = Promise.resolve(rows);
        return {
          limit: vi.fn(() => Promise.resolve(rows)),
          then: promise.then.bind(promise),
          catch: promise.catch.bind(promise),
          finally: promise.finally.bind(promise),
        };
      }

      createUnscopedClientMock.mockReturnValue({
        select: vi.fn(() => ({
          from: vi.fn((table: unknown) => ({
            where: vi.fn(() => {
              if (table === esignSubmissionsTable) return thenable([submissionRow]);
              if (table === esignTemplatesTable) return thenable([templateRow]);
              return thenable([signerRow]);
            }),
          })),
        })),
      });

      // Admin client still handles non-signer-context lookups; keep a minimal
      // stub so any stray .from() call doesn't explode.
      createAdminClientMock.mockReturnValue({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              is: vi.fn(() => ({
                limit: vi.fn(async () => ({ data: [], error: null })),
              })),
            })),
          })),
        })),
      });

      // submitSignature now uses the scoped client for mutations.
      // The scoped client's .update() returns empty => atomic guard triggers double-sign error.
      const scoped = makeScopedMock();
      // The signer row is re-read under the lock and still carries the link in hand.
      scoped.selectFrom = vi.fn(async () => [signerRow]);
      // The submission lock is taken, then the signer row no longer matches.
      scoped.update = vi
        .fn()
        .mockResolvedValueOnce([{ id: 10 }])
        .mockResolvedValueOnce([]);
      createScopedClientMock.mockReturnValue(withTx(scoped));

      await expect(
        submitSignature(
          'test-slug',
          {
            signedValues: { f1: { fieldId: 'f1', type: 'signature', value: TINY_PNG, signedAt: '2026-01-01T00:00:00Z' } },
            consentGiven: true,
          consentVersion: ESIGN_CONSENT_VERSION,
          },
          '127.0.0.1',
          'TestAgent/1.0',
        ),
      ).rejects.toThrow('You have already signed this document');
    });
  });
});
