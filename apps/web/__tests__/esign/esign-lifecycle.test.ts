import { vi, describe, it, expect, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mocks — shared admin client that tracks all operations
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
  flattenSignedPdfMock,
  computeDocumentHashMock,
  uploadSignedDocumentMock,
  sendEmailMock,
  sendBulkEmailMock,
  esignReminderEmailMock,
  esignInvitationEmailMock,
  eqMock,
  andMock,
  isNullMock,
  ltMock,
  orMock,
  gtMock,
  inArrayMock,
  sqlMock,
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
  flattenSignedPdfMock: vi.fn(),
  computeDocumentHashMock: vi.fn(),
  uploadSignedDocumentMock: vi.fn(),
  sendEmailMock: vi.fn(),
  sendBulkEmailMock: vi.fn(async (requests: unknown[]) => ({
    results: requests.map(() => ({ success: true, id: 'email-1' })),
    successCount: requests.length,
    failureCount: 0,
  })),
  esignReminderEmailMock: vi.fn(() => ({ type: 'EsignReminderEmail' })),
  esignInvitationEmailMock: vi.fn(() => ({ type: 'EsignInvitationEmail' })),
  eqMock: vi.fn((...args: unknown[]) => ({ type: 'eq', args })),
  andMock: vi.fn((...args: unknown[]) => ({ type: 'and', args })),
  isNullMock: vi.fn((...args: unknown[]) => ({ type: 'isNull', args })),
  ltMock: vi.fn((...args: unknown[]) => ({ type: 'lt', args })),
  orMock: vi.fn((...args: unknown[]) => ({ type: 'or', args })),
  gtMock: vi.fn((...args: unknown[]) => ({ type: 'gt', args })),
  inArrayMock: vi.fn((...args: unknown[]) => ({ type: 'inArray', args })),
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
  userRoles: { userId: Symbol('roles.userId'), role: Symbol('roles.role') },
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
  gt: gtMock,
  inArray: inArrayMock,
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
  EsignUpdateEmail: vi.fn(() => ({ type: 'EsignUpdateEmail' })),
  EsignCompletedEmail: vi.fn(() => ({ type: 'EsignCompletedEmail' })),
  EsignReminderEmail: esignReminderEmailMock,
  EsignInvitationEmail: esignInvitationEmailMock,
}));

import type { EsignFieldDefinition, EsignFieldsSchema } from '@propertypro/shared';
import {
  createTemplate,
  updateTemplate,
  archiveTemplate,
  cloneTemplate,
  listTemplates,
  createSubmission,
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

function validFieldsSchema(): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: ['signer'],
    fields: [
      {
        id: 'sig-1',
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
  };
}

function twoRoleFieldsSchema(): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: ['signer', 'witness'],
    fields: [
      {
        id: 'sig-1',
        type: 'signature',
        signerRole: 'signer',
        page: 0,
        x: 10,
        y: 20,
        width: 30,
        height: 5,
        required: true,
      },
      {
        id: 'sig-2',
        type: 'signature',
        signerRole: 'witness',
        page: 0,
        x: 10,
        y: 50,
        width: 30,
        height: 5,
        required: true,
      },
    ],
  };
}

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

/** Give a hand-built scoped mock a `transaction` that runs its callback against a client of its own. */
function withTransaction<T extends object>(scoped: T): T {
  const target = scoped as Record<string, unknown>;
  target.transaction ??= async (fn: (tx: unknown) => Promise<unknown>) =>
    fn(transactionClientFor(scoped));
  return scoped;
}

/** A 1x1 PNG, the smallest value the server accepts as a signature image. */
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeScopedMock(overrides: Record<string, unknown> = {}) {
  // The transaction callback gets a client of its own that forwards to this
  // mock, so a test asserts on `update`/`insert` calls whether or not the code
  // opened a transaction, and `txWritesOf` says which went through one.
  const self: { current: unknown } = { current: null };
  const scoped = {
    insert: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    selectFrom: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    update: vi.fn(async (..._args: unknown[]): Promise<ScopedRow[]> => [
      { id: 1, communityId: 1, ...overrides },
    ]),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(transactionClientFor(self.current as object))),
    ...overrides,
  };
  self.current = scoped;
  return scoped;
}

function makeAdminTemplateRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    community_id: 1,
    external_id: 'tpl-ext',
    name: 'Template',
    description: null,
    source_document_path: 'test.pdf',
    template_type: 'custom',
    fields_schema: validFieldsSchema(),
    status: 'active',
    created_by: 'user-1',
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    deleted_at: null,
    ...overrides,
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
  scoped: { selectFrom: ReturnType<typeof vi.fn> },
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
  scoped.selectFrom = vi.fn(async () => {
    callCount++;
    if (callCount === 1) return [signer];
    if (callCount === 2) return [submission];
    if (callCount === 3) return signers;
    if (callCount === 4) return [];
    if (callCount === 5) return [template];
    return [];
  });
}

function makeCommunityAdmin() {
  return {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          limit: vi.fn(async () => ({
            data: [{ name: 'Sunset Condos', timezone: 'America/New_York' }],
            error: null,
          })),
        })),
      })),
    })),
  };
}

/**
 * Creates a configurable admin client mock for the signing flow.
 * Allows different responses for signer, submission, template, and update lookups.
 */
// Drizzle-shaped mock for createUnscopedClient — getSignerContext now reads
// signer/submission/template rows via the app DB instead of the Supabase admin
// client. The chain returns an object that is both await-able and supports
// .limit(n), so the helper covers both `select().from().where()` (prior-signers
// query) and `select().from().where().limit(1)` (single-row lookups).
function snakeToCamelKeys(
  row: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!row) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const camelKey = key.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
    out[camelKey] = value;
  }
  return out;
}

function makeUnscopedSignerContextMock(config: {
  signerRow?: Record<string, unknown> | null;
  submissionRow?: Record<string, unknown> | null;
  templateRow?: Record<string, unknown> | null;
  priorSignerRows?: Record<string, unknown>[];
  communityRow?: Record<string, unknown>;
}) {
  function thenable(rows: unknown[]) {
    const promise = Promise.resolve(rows);
    return {
      limit: vi.fn(() => Promise.resolve(rows)),
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
      finally: promise.finally.bind(promise),
    };
  }

  // Drizzle returns camelCase rows; fixtures throughout these tests use
  // snake_case (Supabase response shape). Convert at the mock boundary so
  // existing fixtures keep working unchanged.
  const signerCamel = snakeToCamelKeys(config.signerRow);
  const submissionCamel = snakeToCamelKeys(config.submissionRow);
  const templateCamel = snakeToCamelKeys(config.templateRow);
  const priorSignersCamel = (config.priorSignerRows ?? []).map(
    (row) => snakeToCamelKeys(row) as Record<string, unknown>,
  );

  // Identify each query by (table, select-shape) so the mock is robust to
  // multiple getSignerContext calls within a test (e.g. test calls
  // getSignerContext, then declineSigning which calls it again internally).
  return {
    select: vi.fn((fields?: unknown) => {
      const isPriorSignersQuery = fields !== undefined;
      return {
        from: vi.fn((table: unknown) => ({
          where: vi.fn(() => {
            if (table === esignSubmissionsTable) {
              return thenable(submissionCamel ? [submissionCamel] : []);
            }
            if (table === esignTemplatesTable) {
              return thenable(templateCamel ? [templateCamel] : []);
            }
            if (table === communitiesTable) {
              return thenable([
                { name: 'Sunset Condos', timezone: 'America/New_York', deletedAt: null, ...config.communityRow },
              ]);
            }
            if (table === usersTable) {
              return thenable([{ fullName: 'Pat Manager' }]);
            }
            // esignSignersTable — distinguish single-signer lookup vs prior-signers
            if (isPriorSignersQuery) {
              return thenable(priorSignersCamel);
            }
            return thenable(signerCamel ? [signerCamel] : []);
          }),
        })),
      };
    }),
  };
}

function makeAdminClientMock(config: {
  signerRow?: Record<string, unknown> | null;
  submissionRow?: Record<string, unknown> | null;
  templateRow?: Record<string, unknown> | null;
  allSignerRows?: Record<string, unknown>[];
  priorSignerRows?: Record<string, unknown>[];
  communityRow?: Record<string, unknown>;
  consentRows?: Record<string, unknown>[];
  updateResult?: Record<string, unknown>[];
  guardUpdateResult?: Record<string, unknown>[];
}) {
  // Configure the unscoped client mock with the same row data so tests that
  // call getSignerContext (which now reads via createUnscopedClient) pick up
  // the same fixtures without changing the test body.
  createUnscopedClientMock.mockReturnValue(
    makeUnscopedSignerContextMock({
      signerRow: config.signerRow,
      submissionRow: config.submissionRow,
      templateRow: config.templateRow,
      priorSignerRows: config.priorSignerRows,
      communityRow: config.communityRow,
    }),
  );
  let fromCallCount = 0;
  const insertCalls: unknown[] = [];
  const updateCalls: { table: string; data: unknown }[] = [];

  const admin = {
    from: vi.fn((table: string) => {
      fromCallCount++;

      function makeSelectChain(data: unknown[] | null) {
        const sc: Record<string, unknown> = {};
        sc.eq = vi.fn(() => sc);
        sc.is = vi.fn(() => sc);
        sc.in = vi.fn(() => sc);
        sc.lt = vi.fn(() => sc);
        sc.limit = vi.fn(async () => ({
          data: data ?? [],
          error: null,
        }));
        sc.then = (resolve: (v: unknown) => void) =>
          resolve({ data: data ?? [], error: null });
        return sc;
      }

      function makeUpdateChain(result: unknown[] | null) {
        const uc: Record<string, unknown> = {};
        uc.eq = vi.fn(() => uc);
        uc.in = vi.fn(() => uc);
        uc.is = vi.fn(() => uc);
        uc.select = vi.fn(async () => ({
          data: result ?? [],
          error: null,
        }));
        uc.then = (resolve: (v: unknown) => void) =>
          resolve({ data: result ?? [], error: null });
        return uc;
      }

      const c: Record<string, unknown> = {};

      c.select = vi.fn(() => {
        if (table === 'esign_signers') {
          // Multiple select calls on signers: first for signer lookup, later for all signers
          if (config.allSignerRows && fromCallCount > 3) {
            return makeSelectChain(config.allSignerRows);
          }
          if (config.priorSignerRows && fromCallCount > 3) {
            return makeSelectChain(config.priorSignerRows);
          }
          return makeSelectChain(config.signerRow ? [config.signerRow] : []);
        }
        if (table === 'esign_submissions') {
          return makeSelectChain(config.submissionRow ? [config.submissionRow] : []);
        }
        if (table === 'esign_templates') {
          return makeSelectChain(config.templateRow ? [config.templateRow] : []);
        }
        if (table === 'esign_consent') {
          return makeSelectChain(config.consentRows ?? []);
        }
        return makeSelectChain([]);
      });

      c.update = vi.fn((data: unknown) => {
        updateCalls.push({ table, data });

        if (table === 'esign_submissions' && config.guardUpdateResult !== undefined) {
          return makeUpdateChain(config.guardUpdateResult);
        }
        return makeUpdateChain(config.updateResult ?? [{ id: 1 }]);
      });

      c.insert = vi.fn(async (data: unknown) => {
        insertCalls.push({ table, data });
        return { data: [{ id: insertCalls.length }], error: null };
      });

      return c;
    }),
    _insertCalls: insertCalls,
    _updateCalls: updateCalls,
  };

  return admin;
}

// ---------------------------------------------------------------------------
// Integration Tests
// ---------------------------------------------------------------------------

describe('E-Sign Full Lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logAuditEventMock.mockResolvedValue(undefined);
    flattenSignedPdfMock.mockResolvedValue(new Uint8Array([1, 2, 3]));
    computeDocumentHashMock.mockReturnValue('abc123hash');
    uploadSignedDocumentMock.mockResolvedValue('communities/1/esign-signed/1/signed.pdf');
    sendEmailMock.mockResolvedValue({ id: 'email-1' });

    // Default admin client mock that handles both users and communities lookups
    createAdminClientMock.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: { full_name: 'Admin User', email: 'admin@test.com' },
                  error: null,
                })),
                limit: vi.fn(async () => ({
                  data: [{ full_name: 'Admin User', email: 'admin@test.com' }],
                  error: null,
                })),
              })),
            })),
          };
        }
        // communities
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: [{ name: 'Test Community', timezone: 'America/New_York' }],
                error: null,
              })),
              single: vi.fn(async () => ({
                data: { name: 'Test Community', timezone: 'America/New_York' },
                error: null,
              })),
            })),
          })),
        };
      }),
    });
  });

  // =========================================================================
  // Happy Path: Template + Submission + Signing
  // =========================================================================

  describe('Happy Path: Parallel Signing', () => {
    it('creates template, submission, and allows both signers to sign', async () => {
      // Step 1: Create template
      const templateScoped = makeScopedMock({ name: 'Parallel Template', id: 1 });
      createScopedClientMock.mockReturnValue(templateScoped);

      const template = await createTemplate(1, 'admin-1', {
        name: 'Parallel Template',
        templateType: 'custom',
        sourceDocumentPath: 'docs/test.pdf',
        fieldsSchema: twoRoleFieldsSchema(),
      });

      expect(template).toBeDefined();
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_template_created' }),
      );
    });

    it('creates a submission with multiple signers and logs events', async () => {
      const insertCalls: unknown[] = [];
      const scoped = {
        selectFrom: vi.fn(async () => [{
          id: 1,
          communityId: 1,
          fieldsSchema: twoRoleFieldsSchema(),
          sourceDocumentPath: 'test.pdf',
          status: 'active',
          name: 'Template',
        }]),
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
      };
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const result = await createSubmission(1, 'admin-1', {
        templateId: 1,
        signers: [
          { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
          { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 0 },
        ],
        signingOrder: 'parallel',
        sendEmail: true,
      });

      expect(result.submission).toBeDefined();
      expect(result.signers).toHaveLength(2);
      // 1 submission + 1 batch signers insert + 1 event, then one batch insert
      // recording the outcome of both invitations = 4 inserts
      expect(scoped.insert).toHaveBeenCalledTimes(4);
      expect(sendBulkEmailMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('Happy Path: Sequential Signing', () => {
    it('marks second signer as waiting when first has not signed', async () => {
      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const admin = makeAdminClientMock({
        signerRow: {
          id: 2, community_id: 1, submission_id: 10, external_id: 'ext-2',
          user_id: null, email: 'b@test.com', name: 'Bob', role: 'signer',
          slug: 'slug-bob', sort_order: 1, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'sequential', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
        priorSignerRows: [
          {
            id: 1, community_id: 1, submission_id: 10, sort_order: 0,
            status: 'pending', name: 'Alice', deleted_at: null,
          },
        ],
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-bob');

      expect(context.isWaiting).toBe(true);
      expect(context.waitingFor).toBe('Alice');
      expect(scoped.update).not.toHaveBeenCalled();
    });

    it('allows second signer to proceed when first has completed', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 2, community_id: 1, submission_id: 10, external_id: 'ext-2',
          user_id: null, email: 'b@test.com', name: 'Bob', role: 'signer',
          slug: 'slug-bob', sort_order: 1, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'sequential', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
        priorSignerRows: [
          {
            id: 1, community_id: 1, submission_id: 10, sort_order: 0,
            status: 'completed', name: 'Alice', deleted_at: null,
          },
        ],
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-bob');

      expect(context.isWaiting).toBe(false);
    });

    it('checks sortOrder=0 signers for prior completion in sequential mode', async () => {
      // Even signers with sortOrder=0 should be checked — the fix removed the sortOrder > 0 guard
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-alice', sort_order: 0, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'sequential', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
        // No prior signers (sortOrder < 0 doesn't exist)
        priorSignerRows: [],
      });

      createAdminClientMock.mockReturnValue(admin);

      // sortOrder=0 signer with no prior signers should NOT be waiting
      const context = await getSignerContext('slug-alice');
      expect(context.isWaiting).toBe(false);
    });

    it('rejects a signing link when submissionExternalId does not match the slug', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 2, community_id: 1, submission_id: 10, external_id: 'ext-2',
          user_id: null, email: 'b@test.com', name: 'Bob', role: 'signer',
          slug: 'slug-bob', sort_order: 1, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });

      createAdminClientMock.mockReturnValue(admin);

      await expect(getSignerContext('slug-bob', 'wrong-sub-ext')).rejects.toThrow(
        'This signing link does not work',
      );
    });
  });

  // =========================================================================
  // Decline Flow
  // =========================================================================

  describe('Decline Flow', () => {
    it('marks signer as declined and submission as declined', async () => {
      // getSignerContext uses admin client for slug-based lookup
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-decline', sort_order: 0, status: 'opened',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });

      createAdminClientMock.mockReturnValue(admin);

      // declineSigning now uses scoped client for mutations
      const scoped = makeScopedMock();
      // The signer is re-read under the lock and still carries the link in hand.
      scoped.selectFrom = vi.fn(async () => [{ id: 1, communityId: 1, slug: 'slug-decline', status: 'opened' }]);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const result = await declineSigning('slug-decline', 'I disagree with the terms');

      expect(result.success).toBe(true);
      // Should have called scoped.update twice (signer declined, submission declined)
      expect(scoped.update).toHaveBeenCalledTimes(2);
      expect(scoped.update).toHaveBeenCalledWith(
        esignSignersTable,
        expect.objectContaining({ status: 'declined' }),
        expect.anything(),
      );
      expect(scoped.update).toHaveBeenCalledWith(
        esignSubmissionsTable,
        expect.objectContaining({ status: 'declined' }),
        expect.anything(),
      );
      // Should have inserted a declined event via scoped client
      expect(scoped.insert).toHaveBeenCalledWith(
        esignEventsTable,
        expect.objectContaining({ eventType: 'declined' }),
      );
    });

    it('returns declined signer context but blocks follow-up actions', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-declined', sort_order: 0, status: 'declined',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: false,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: makeAdminTemplateRow(),
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-declined');

      expect(context.signer.status).toBe('declined');
      expect(createScopedClientMock).not.toHaveBeenCalled();
      await expect(declineSigning('slug-declined')).rejects.toThrow(
        'You have declined to sign this document',
      );
    });
  });

  // =========================================================================
  // Cancellation Flow
  // =========================================================================

  describe('Cancellation Flow', () => {
    it('cancels a pending submission and logs the event', async () => {
      const scoped = makeScopedMock();
      let callCount = 0;
      scoped.selectFrom = vi.fn(async () => {
        callCount++;
        if (callCount === 1) return [{ id: 1, communityId: 1, status: 'pending' }];
        if (callCount === 2) return [{ id: 10, communityId: 1 }]; // signers
        return []; // events
      });
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await cancelSubmission(1, 'user-1', 1);

      expect(scoped.update).toHaveBeenCalledWith(
        esignSubmissionsTable,
        expect.objectContaining({ status: 'cancelled' }),
        expect.anything(),
      );
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_submission_cancelled' }),
      );
    });

    it('returns cancelled submission context and blocks actions', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-cancel', sort_order: 0, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'cancelled', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: makeAdminTemplateRow(),
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-cancel');

      expect(context.submission.status).toBe('cancelled');
      expect(context.submission.effectiveStatus).toBe('cancelled');
      expect(createScopedClientMock).not.toHaveBeenCalled();
      await expect(declineSigning('slug-cancel')).rejects.toThrow(
        'This signing request has been canceled',
      );
    });
  });

  // =========================================================================
  // Expiration Flow
  // =========================================================================

  describe('Expiration Flow', () => {
    it('returns expired effective status when pending submission is past expiresAt', async () => {
      const pastDate = new Date('2025-01-01').toISOString();

      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-expired', sort_order: 0, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2025-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: true,
          expires_at: pastDate, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2025-01-01', updated_at: '2025-01-01', deleted_at: null,
        },
        templateRow: makeAdminTemplateRow(),
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-expired');

      expect(context.submission.status).toBe('pending');
      expect(context.submission.effectiveStatus).toBe('expired');
      expect(createScopedClientMock).not.toHaveBeenCalled();
      await expect(declineSigning('slug-expired')).rejects.toThrow(
        'This signing request has expired',
      );
    });

    it('returns explicitly expired submission context and blocks actions', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-exp-status', sort_order: 0, status: 'pending',
          opened_at: null, completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2025-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'expired', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2025-01-01', updated_at: '2025-01-01', deleted_at: null,
        },
        templateRow: makeAdminTemplateRow(),
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-exp-status');

      expect(context.submission.status).toBe('expired');
      expect(context.submission.effectiveStatus).toBe('expired');
      expect(createScopedClientMock).not.toHaveBeenCalled();
      await expect(declineSigning('slug-exp-status')).rejects.toThrow(
        'This signing request has expired',
      );
    });
  });

  // =========================================================================
  // Signature Validation & Finalization
  // =========================================================================

  describe('Signature Validation & Finalization', () => {
    it('rejects signed values for unknown field IDs', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-validate', sort_order: 0, status: 'opened',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: false,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });
      createAdminClientMock.mockReturnValue(admin);

      const scoped = makeScopedMock();
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await expect(
        submitSignature(
          'slug-validate',
          {
            signedValues: {
              bad: {
                fieldId: 'unknown-field',
                type: 'signature',
                value: TINY_PNG,
                signedAt: '2026-01-01T00:00:00Z',
              },
            },
            consentGiven: true,
          consentVersion: ESIGN_CONSENT_VERSION,
          },
          '127.0.0.1',
          'TestAgent/1.0',
          'sub-ext',
        ),
      ).rejects.toThrow('does not belong to this document');

      expect(scoped.update).not.toHaveBeenCalled();
    });

    it('returns processing_failed when signed document finalization fails', async () => {
      flattenSignedPdfMock.mockRejectedValueOnce(new Error('flatten failed'));

      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-finalize-fail', sort_order: 0, status: 'opened',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: false,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });
      createAdminClientMock.mockReturnValue(admin);

      let updateCallCount = 0;
      const scopedInsertCalls: Array<{ table: unknown; data: Record<string, unknown> }> = [];
      const scoped = {
        update: vi.fn(async (_table: unknown, data: Record<string, unknown>) => {
          updateCallCount++;
          if (updateCallCount === 1) return [{ id: 10 }]; // the submission lock
          if (updateCallCount === 2) return [{ id: 1 }]; // the signer
          if (updateCallCount === 3) return [{ id: 10, templateId: 1 }]; // the finalization claim
          return [{ id: 10, ...data }];
        }),
        insert: vi.fn(async (table: unknown, data: Record<string, unknown>) => {
          scopedInsertCalls.push({ table, data });
          return [{ id: scopedInsertCalls.length }];
        }),
        selectFrom: vi.fn(async (table: unknown) => {
          if (table === esignSignersTable) {
            return [{
              id: 1,
              communityId: 1,
              submissionId: 10,
              role: 'signer',
              slug: 'slug-finalize-fail',
              status: 'completed',
              signedValues: {
                f1: {
                  fieldId: 'sig-1',
                  type: 'signature',
                  value: TINY_PNG,
                  signedAt: '2026-01-01T00:00:00Z',
                },
              },
            }];
          }
          if (table === esignTemplatesTable) {
            return [{
              id: 1,
              communityId: 1,
              name: 'Template',
              sourceDocumentPath: 'test.pdf',
              fieldsSchema: validFieldsSchema(),
            }];
          }
          return [];
        }),
      };
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const result = await submitSignature(
        'slug-finalize-fail',
        {
          signedValues: {
            f1: {
              fieldId: 'sig-1',
              type: 'signature',
              value: TINY_PNG,
              signedAt: '2026-01-01T00:00:00Z',
            },
          },
          consentGiven: true,
        consentVersion: ESIGN_CONSENT_VERSION,
        },
        '127.0.0.1',
        'TestAgent/1.0',
        'sub-ext',
      );

      // The signature is saved, so the signer is not told it failed.
      expect(result.success).toBe(true);
      expect(result.message).toContain('Your signature is saved');
      expect(result.submissionStatus).toBe('processing_failed');
      expect(
        scopedInsertCalls.some(
          (call) =>
            call.table === esignEventsTable &&
            call.data.eventType === 'submission_processing_failed',
        ),
      ).toBe(true);
      // The failure and its event are written through the transaction's own client.
      expect(txWritesOf(scoped)).toContainEqual({ method: 'insert', table: esignEventsTable });
    });
  });

  // =========================================================================
  // Reminder Lifecycle
  // =========================================================================

  describe('Reminder Lifecycle', () => {
    it('allows 3 reminders then rejects the 4th', async () => {
      const scoped = makeScopedMock();
      createAdminClientMock.mockReturnValue(makeCommunityAdmin());

      // First 3 reminders succeed
      for (let i = 0; i < 3; i++) {
        vi.clearAllMocks();
        logAuditEventMock.mockResolvedValue(undefined);
        sendEmailMock.mockResolvedValue({ id: `email-${i + 1}` });
        createAdminClientMock.mockReturnValue(makeCommunityAdmin());
        queueReminderSelects(scoped, {
          signer: makeReminderSigner({ reminderCount: i }),
          signers: [makeReminderSigner({ reminderCount: i })],
        });
        scoped.update = vi.fn(async () => [{ id: 1, reminderCount: i + 1 }]);
        scoped.insert = vi.fn(async () => [{ id: 1 }]);
        createScopedClientMock.mockReturnValue(withTransaction(scoped));

        await sendReminder(1, 'user-1', 10, 1);
        expect(scoped.update).toHaveBeenCalled();
        expect(sendEmailMock).toHaveBeenCalledTimes(1);
      }

      // 4th reminder should fail
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      sendEmailMock.mockResolvedValue({ id: 'email-4' });
      createAdminClientMock.mockReturnValue(makeCommunityAdmin());
      queueReminderSelects(scoped, {
        signer: makeReminderSigner({ reminderCount: 3 }),
        signers: [makeReminderSigner({ reminderCount: 3 })],
      });
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await expect(sendReminder(1, 'user-1', 10, 1)).rejects.toThrow(
        'sent 3 reminders, which is the most allowed',
      );
      expect(sendEmailMock).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // Consent Dual-Path
  // =========================================================================

  describe('Consent Dual-Path', () => {
    it('creates consent record for internal signer (with userId)', async () => {
      // getSignerContext uses admin client for slug-based lookup
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: 'user-internal', email: 'internal@test.com', name: 'Internal',
          role: 'signer', slug: 'slug-internal', sort_order: 0, status: 'opened',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });
      createAdminClientMock.mockReturnValue(admin);

      // submitSignature now uses scoped client for mutations
      // Track insert calls to verify consent record creation
      const scopedInsertCalls: { table: unknown; data: unknown }[] = [];
      let selectFromCallCount = 0;
      const scoped = {
        update: vi.fn(async () => [{ id: 1 }]), // atomic guard succeeds
        insert: vi.fn(async (table: unknown, data: unknown) => {
          scopedInsertCalls.push({ table, data });
          return [{ id: scopedInsertCalls.length }];
        }),
        selectFrom: vi.fn(async () => {
          selectFromCallCount++;
          // First selectFrom: the signer, re-read under the lock
          if (selectFromCallCount === 1) return [{ id: 1, communityId: 1, slug: 'slug-internal', status: 'opened' }];
          // Second selectFrom: consent lookup (no existing consent)
          if (selectFromCallCount === 2) return [];
          // Third selectFrom: all signers for completion check
          if (selectFromCallCount === 3) return [{ id: 1, communityId: 1, status: 'completed', submissionId: 10 }];
          return [];
        }),
      };
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await submitSignature(
        'slug-internal',
        {
          signedValues: { f1: { fieldId: 'sig-1', type: 'signature', value: TINY_PNG, signedAt: '2026-01-01T00:00:00Z' } },
          consentGiven: true,
        consentVersion: ESIGN_CONSENT_VERSION,
        },
        '127.0.0.1',
        'TestAgent/1.0',
      );

      // Should have inserted a consent record for the internal user via scoped client
      const consentInsert = scopedInsertCalls.find((c) => c.table === esignConsentTable);
      expect(consentInsert).toBeDefined();

      // Should have inserted a consent_given event via scoped client
      const consentEvent = scopedInsertCalls.find(
        (c) => c.table === esignEventsTable && (c.data as Record<string, unknown>).eventType === 'consent_given',
      );
      expect(consentEvent).toBeDefined();
    });

    it('does not create consent record for external signer (no userId)', async () => {
      // getSignerContext uses admin client for slug-based lookup
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, // External signer — no userId
          email: 'external@test.com', name: 'External',
          role: 'signer', slug: 'slug-external', sort_order: 0, status: 'opened',
          opened_at: '2026-01-01', completed_at: null, signed_values: null,
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: true,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: {
          id: 1, community_id: 1, external_id: 'tpl-ext', name: 'Template',
          description: null, source_document_path: 'test.pdf',
          template_type: 'custom', fields_schema: validFieldsSchema(),
          status: 'active', created_by: 'user-1', created_at: '2026-01-01',
          updated_at: '2026-01-01', deleted_at: null,
        },
      });
      createAdminClientMock.mockReturnValue(admin);

      // submitSignature now uses scoped client for mutations
      const scopedInsertCalls: { table: unknown; data: unknown }[] = [];
      const scoped = {
        update: vi.fn(async () => [{ id: 1 }]), // atomic guard succeeds
        insert: vi.fn(async (table: unknown, data: unknown) => {
          scopedInsertCalls.push({ table, data });
          return [{ id: scopedInsertCalls.length }];
        }),
        selectFrom: vi.fn(async () => {
          // All signers for completion check — one signer, completed
          return [{ id: 1, communityId: 1, slug: 'slug-external', status: 'completed', submissionId: 10 }];
        }),
      };
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await submitSignature(
        'slug-external',
        {
          signedValues: { f1: { fieldId: 'sig-1', type: 'signature', value: TINY_PNG, signedAt: '2026-01-01T00:00:00Z' } },
          consentGiven: true,
        consentVersion: ESIGN_CONSENT_VERSION,
        },
        '127.0.0.1',
        'TestAgent/1.0',
      );

      // Should NOT have a consent record insert (external signer has no userId)
      const consentInsert = scopedInsertCalls.find((c) => c.table === esignConsentTable);
      expect(consentInsert).toBeUndefined();

      // But should still have a consent_given event
      const consentEvent = scopedInsertCalls.find(
        (c) => c.table === esignEventsTable && (c.data as Record<string, unknown>).eventType === 'consent_given',
      );
      expect(consentEvent).toBeDefined();
    });
  });

  // =========================================================================
  // Security: Cross-submission reminder
  // =========================================================================

  describe('Security: Cross-submission reminder', () => {
    it('rejects reminder when signerId belongs to a different submission', async () => {
      const scoped = makeScopedMock();
      // AND filter on (signers.id = signerId AND signers.submissionId = submissionId)
      // returns empty since the signer belongs to a different submission
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await expect(sendReminder(1, 'user-1', 999, 1)).rejects.toThrow('Signer not found');
    });
  });

  // =========================================================================
  // Security: Double-sign prevention
  // =========================================================================

  describe('Security: Double-sign prevention', () => {
    it('returns completed signer context but blocks repeat actions', async () => {
      const admin = makeAdminClientMock({
        signerRow: {
          id: 1, community_id: 1, submission_id: 10, external_id: 'ext-1',
          user_id: null, email: 'a@test.com', name: 'Alice', role: 'signer',
          slug: 'slug-complete', sort_order: 0, status: 'completed',
          opened_at: '2026-01-01', completed_at: '2026-01-02', signed_values: {},
          reminder_count: 0, created_at: '2026-01-01', deleted_at: null,
        },
        submissionRow: {
          id: 10, community_id: 1, template_id: 1, external_id: 'sub-ext',
          status: 'pending', signing_order: 'parallel', send_email: false,
          expires_at: null, completed_at: null, signed_document_path: null,
          message_subject: null, message_body: null, created_by: 'user-1',
          created_at: '2026-01-01', updated_at: '2026-01-01', deleted_at: null,
        },
        templateRow: makeAdminTemplateRow(),
      });

      createAdminClientMock.mockReturnValue(admin);

      const context = await getSignerContext('slug-complete');

      expect(context.signer.status).toBe('completed');
      expect(createScopedClientMock).not.toHaveBeenCalled();
      await expect(declineSigning('slug-complete')).rejects.toThrow(
        'You have already signed this document',
      );
    });
  });

  // =========================================================================
  // Template Lifecycle
  // =========================================================================

  describe('Template Lifecycle', () => {
    it('create -> update -> clone -> archive flow', async () => {
      // Create
      const scoped = makeScopedMock({
        name: 'Original',
        fieldsSchema: validFieldsSchema(),
        status: 'active',
        description: 'Desc',
        sourceDocumentPath: 'doc.pdf',
        templateType: 'custom',
      });
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const created = await createTemplate(1, 'user-1', {
        name: 'Original',
        templateType: 'custom',
        sourceDocumentPath: 'doc.pdf',
        fieldsSchema: validFieldsSchema(),
      });
      expect(created).toBeDefined();

      // Update
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const updated = await updateTemplate(1, 'user-1', 1, { name: 'Updated' });
      expect(updated).toBeDefined();
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_template_updated' }),
      );

      // Clone
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const cloned = await cloneTemplate(1, 'user-1', 1, 'Cloned Copy');
      expect(cloned).toBeDefined();
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'esign_template_cloned',
          metadata: expect.objectContaining({ sourceTemplateId: 1 }),
        }),
      );

      // Archive
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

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

    it('archived templates are excluded when filtering by active status', async () => {
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => [
        { id: 1, communityId: 1, status: 'active' },
      ]);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const result = await listTemplates(1, { status: 'active' });
      expect(result).toHaveLength(1);
      expect(eqMock).toHaveBeenCalledWith(esignTemplatesTable.status, 'active');
    });
  });

  // =========================================================================
  // Consent management lifecycle
  // =========================================================================

  describe('Consent Management Lifecycle', () => {
    it('reports no consent -> grant consent via signing -> revoke consent', async () => {
      // Step 1: No active consent
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const noConsent = await getConsentStatus(1, 'user-1');
      expect(noConsent.hasActiveConsent).toBe(false);

      // Step 2: After signing, consent exists
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      const givenDate = new Date('2026-01-15');
      scoped.selectFrom = vi.fn(async () => [{ id: 1, givenAt: givenDate }]);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const hasConsent = await getConsentStatus(1, 'user-1');
      expect(hasConsent.hasActiveConsent).toBe(true);
      expect(hasConsent.givenAt).toEqual(givenDate);

      // Step 3: Revoke consent
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
      scoped.update = vi.fn(async () => [{ id: 1 }]);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await revokeConsent(1, 'user-1');
      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'esign_consent_revoked' }),
      );

      // Step 4: After revocation, no active consent
      vi.clearAllMocks();
      scoped.selectFrom = vi.fn(async () => []);
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      const afterRevoke = await getConsentStatus(1, 'user-1');
      expect(afterRevoke.hasActiveConsent).toBe(false);
    });
  });
  // -------------------------------------------------------------------------
  // A request keeps the fields it was SENT with (migration 0063).
  //
  // Before the snapshot, a submission stored only `template_id` and the public
  // signing route read `template.fields_schema` live on EVERY open. Editing a
  // template therefore changed the document under the people signing it, and
  // two signers on one request could be served different fields.
  // -------------------------------------------------------------------------
  describe('Field schema snapshot', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      logAuditEventMock.mockResolvedValue(undefined);
    });

    it('captures the template layout onto the request at send time', async () => {
      const schema = validFieldsSchema();
      const scoped = makeScopedMock();
      scoped.selectFrom = vi.fn(async () => [
        {
          id: 3,
          communityId: 1,
          fieldsSchema: schema,
          sourceDocumentPath: 'communities/1/esign-templates/proxy.pdf',
          status: 'active',
        },
      ]);
      const inserted: Record<string, unknown>[] = [];
      scoped.insert = vi.fn(async (_table: unknown, values: unknown) => {
        inserted.push(values as Record<string, unknown>);
        return [{ id: 10, communityId: 1, externalId: 'sub-ext' }];
      });
      createScopedClientMock.mockReturnValue(withTransaction(scoped));

      await createSubmission(1, 'user-1', {
        templateId: 3,
        signers: [{ email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: false,
      });

      const submissionInsert = inserted[0]!;
      expect(submissionInsert.fieldsSchema).toEqual(schema);
      expect(submissionInsert.sourceDocumentPath).toBe(
        'communities/1/esign-templates/proxy.pdf',
      );
    });

    it('serves the snapshot, not the template as it stands now', async () => {
      // The manager edited the template after sending. The signer must still
      // see what they were sent.
      const sentWith = validFieldsSchema();
      const editedSince = twoRoleFieldsSchema();

      createUnscopedClientMock.mockReturnValue(
        makeUnscopedSignerContextMock({
          signerRow: makeReminderSigner({ submissionId: 10, slug: 'slug-1' }),
          submissionRow: makeReminderSubmission({
            id: 10,
            fieldsSchema: sentWith,
            sourceDocumentPath: 'communities/1/esign-templates/as-sent.pdf',
          }),
          templateRow: makeReminderTemplate({ fieldsSchema: editedSince }),
        }),
      );

      const context = await getSignerContext('slug-1');

      expect(context.fieldsSchema).toEqual(sentWith);
      expect(context.fieldsSchema).not.toEqual(editedSince);
      expect(context.sourceDocumentPath).toBe(
        'communities/1/esign-templates/as-sent.pdf',
      );
    });

    it('falls back to the template for a request sent before the snapshot existed', async () => {
      // Every row that predates migration 0063 reads NULL and must keep working.
      const templateSchema = validFieldsSchema();

      createUnscopedClientMock.mockReturnValue(
        makeUnscopedSignerContextMock({
          signerRow: makeReminderSigner({ submissionId: 10, slug: 'slug-1' }),
          submissionRow: makeReminderSubmission({
            id: 10,
            fieldsSchema: null,
            sourceDocumentPath: null,
          }),
          templateRow: makeReminderTemplate({ fieldsSchema: templateSchema }),
        }),
      );

      const context = await getSignerContext('slug-1');

      expect(context.fieldsSchema).toEqual(templateSchema);
      expect(context.sourceDocumentPath).toBe(
        'communities/1/esign-templates/proxy.pdf',
      );
    });

    it('resolves a request that has no template at all', async () => {
      // A one-off send: uploaded, addressed, sent, with no template created.
      const ownSchema = validFieldsSchema();

      createUnscopedClientMock.mockReturnValue(
        makeUnscopedSignerContextMock({
          signerRow: makeReminderSigner({ submissionId: 10, slug: 'slug-1' }),
          submissionRow: makeReminderSubmission({
            id: 10,
            templateId: null,
            fieldsSchema: ownSchema,
            sourceDocumentPath: 'communities/1/esign-templates/one-off.pdf',
          }),
          templateRow: null,
        }),
      );

      const context = await getSignerContext('slug-1');

      expect(context.template).toBeNull();
      expect(context.fieldsSchema).toEqual(ownSchema);
      expect(context.sourceDocumentPath).toBe(
        'communities/1/esign-templates/one-off.pdf',
      );
    });

    it('still refuses a link whose template is gone and which carries no snapshot', async () => {
      // Nothing to serve: no snapshot, and the template it pointed at is gone.
      createUnscopedClientMock.mockReturnValue(
        makeUnscopedSignerContextMock({
          signerRow: makeReminderSigner({ submissionId: 10, slug: 'slug-1' }),
          submissionRow: makeReminderSubmission({ id: 10, fieldsSchema: null }),
          templateRow: null,
        }),
      );

      await expect(getSignerContext('slug-1')).rejects.toThrow(/could not be found/i);
    });
  });
});

/**
 * Sending a document that has no template.
 *
 * The builder's send path starts from a document, not from a template — the
 * same act as saving a template, with a different ending. The request carries
 * its own field layout and its own PDF, and never reads `esign_templates`.
 */
describe('E-Sign: send with no template', () => {
  function makeInsertCapturingScoped() {
    const inserts: Array<{ table: unknown; data: unknown }> = [];
    return {
      inserts,
      selectFrom: vi.fn(async (table: unknown) => {
        if (table === esignTemplatesTable) {
          throw new Error('a template-less send must not read esign_templates');
        }
        return [];
      }),
      insert: vi.fn(async (table: unknown, data: unknown) => {
        inserts.push({ table, data });
        if (Array.isArray(data)) {
          return data.map((item: Record<string, unknown>, i: number) => ({
            id: i + 1,
            communityId: 1,
            ...item,
          }));
        }
        return [
          {
            id: 77,
            communityId: 1,
            externalId: 'sub-ext-oneoff',
            ...(data as Record<string, unknown>),
          },
        ];
      }),
      update: vi.fn(async () => []),
    };
  }

  const ONE_OFF_DOC = {
    name: 'Limited proxy.pdf',
    sourceDocumentPath: 'communities/1/esign-templates/one-off.pdf',
    fieldsSchema: twoRoleFieldsSchema(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    logAuditEventMock.mockResolvedValue(undefined);
    sendEmailMock.mockResolvedValue({ id: 'email-1' });
    // Sender-name and community-name lookups, the only admin reads on this path.
    const chain = {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(async () => ({
            data: { full_name: 'Admin User', email: 'admin@test.com' },
            error: null,
          })),
          limit: vi.fn(async () => ({
            data: [{ name: 'Test Community' }],
            error: null,
          })),
        })),
      })),
    };
    createAdminClientMock.mockReturnValue({ from: vi.fn(() => chain) });
  });

  it('stores the request’s own schema and PDF, with no template id', async () => {
    const scoped = makeInsertCapturingScoped();
    createScopedClientMock.mockReturnValue(withTransaction(scoped));

    const result = await createSubmission(1, 'admin-1', {
      document: ONE_OFF_DOC,
      signers: [
        { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 1 },
      ],
      signingOrder: 'parallel',
      sendEmail: false,
    });

    expect(result.signers).toHaveLength(2);
    const submissionInsert = scoped.inserts[0]!.data as Record<string, unknown>;
    expect(submissionInsert.templateId).toBeNull();
    expect(submissionInsert.fieldsSchema).toEqual(ONE_OFF_DOC.fieldsSchema);
    expect(submissionInsert.sourceDocumentPath).toBe(ONE_OFF_DOC.sourceDocumentPath);
  });

  it('rejects a signer whose role the supplied schema does not declare', async () => {
    // Same rule as the template path — the check just reads the other schema.
    createScopedClientMock.mockReturnValue(makeInsertCapturingScoped());

    await expect(
      createSubmission(1, 'admin-1', {
        document: ONE_OFF_DOC,
        signers: [{ email: 'a@test.com', name: 'Alice', role: 'landlord', sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: false,
      }),
    ).rejects.toThrow(/not defined/i);
  });

  it('refuses a request that names neither a template nor a document', async () => {
    createScopedClientMock.mockReturnValue(makeInsertCapturingScoped());

    await expect(
      createSubmission(1, 'admin-1', {
        signers: [{ email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: false,
      }),
    ).rejects.toThrow(/template or a document/i);
  });

  it('names the document in the invitation email, there being no template name', async () => {
    const scoped = makeInsertCapturingScoped();
    createScopedClientMock.mockReturnValue(withTransaction(scoped));


    await createSubmission(1, 'admin-1', {
      document: ONE_OFF_DOC,
      signers: [
        { email: 'a@test.com', name: 'Alice', role: 'signer', sortOrder: 0 },
        { email: 'b@test.com', name: 'Bob', role: 'witness', sortOrder: 1 },
      ],
      signingOrder: 'parallel',
      sendEmail: true,
    });

    expect(sendBulkEmailMock).toHaveBeenCalledWith(
      [
        expect.objectContaining({ to: 'a@test.com', subject: 'Signature requested: Limited proxy.pdf' }),
        expect.objectContaining({ to: 'b@test.com', subject: 'Signature requested: Limited proxy.pdf' }),
      ],
      { partial: true },
    );
  });
});

/**
 * A one-off document's layout gets the same shape checks a template's does.
 *
 * Two of those checks have no equivalent in the route contract: a field can sit
 * inside 0-100 on both axes and still run off the page once its width is added,
 * and a field can name a role the schema never declares, which no signer can
 * ever fill.
 */
describe('E-Sign: send with no template — field layout validation', () => {
  const scoped = {
    selectFrom: vi.fn(async () => {
      throw new Error('must not read esign_templates');
    }),
    insert: vi.fn(async () => [{ id: 1, communityId: 1, externalId: 'x' }]),
    update: vi.fn(async () => []),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockReturnValue(withTransaction(scoped));
  });

  function sendWithFields(fields: EsignFieldDefinition[], signerRoles = ['owner']) {
    return createSubmission(1, 'admin-1', {
      document: {
        name: 'Doc.pdf',
        sourceDocumentPath: 'communities/1/esign-templates/d.pdf',
        fieldsSchema: { version: 1, signerRoles, fields },
      },
      signers: [{ email: 'a@test.com', name: 'Alice', role: 'owner', sortOrder: 0 }],
      signingOrder: 'parallel',
      sendEmail: false,
    });
  }

  const baseField: EsignFieldDefinition = {
    id: 'f1',
    type: 'signature',
    signerRole: 'owner',
    page: 0,
    x: 10,
    y: 10,
    width: 20,
    height: 5,
    required: true,
  };

  it('rejects a field that runs off the right edge once its width is counted', async () => {
    await expect(sendWithFields([{ ...baseField, x: 90, width: 20 }])).rejects.toThrow(
      /beyond page bounds/i,
    );
    expect(scoped.insert).not.toHaveBeenCalled();
  });

  it('rejects a field addressed to a role the layout does not declare', async () => {
    await expect(
      sendWithFields([{ ...baseField, signerRole: 'witness' }], ['owner']),
    ).rejects.toThrow(/not in template roles/i);
    expect(scoped.insert).not.toHaveBeenCalled();
  });

  it('accepts a layout that sits inside the page', async () => {
    await expect(sendWithFields([baseField])).resolves.toBeDefined();
  });
});
