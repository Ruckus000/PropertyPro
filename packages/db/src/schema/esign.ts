/**
 * E-signature tables — DocuSeal integration for legally binding e-signatures.
 *
 * Tables:
 * - esign_templates: Maps to DocuSeal templates, community-scoped
 * - esign_submissions: A specific signing request sent to one or more signers
 * - esign_signers: Individual signers within a submission
 * - esign_events: Append-only audit trail for all e-sign actions
 * - esign_consent: UETA/ESIGN Act consent records per user
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { communities } from './communities';
import { documents } from './documents';
import { users } from './users';

// ---------------------------------------------------------------------------
// esign_templates
// ---------------------------------------------------------------------------

export const esignTemplates = pgTable(
  'esign_templates',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    docusealTemplateId: integer('docuseal_template_id'),
    externalId: text('external_id').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    sourceDocumentPath: text('source_document_path'),
    templateType: text('template_type'),
    fieldsSchema: jsonb('fields_schema'),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_esign_templates_community').on(table.communityId),
  ],
);

// ---------------------------------------------------------------------------
// esign_submissions
// ---------------------------------------------------------------------------

export const esignSubmissions = pgTable(
  'esign_submissions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    /**
     * Nullable since 0063: a one-off send has no template. It carries its own
     * `fieldsSchema` and `sourceDocumentPath` instead.
     */
    templateId: bigint('template_id', { mode: 'number' }).references(
      () => esignTemplates.id,
      { onDelete: 'restrict' },
    ),
    /**
     * The field layout this request was SENT with, captured at create time.
     *
     * Without it the public signing route reads the template live on every
     * open, so editing a template changes the document under the people
     * signing it, and two signers on one request can be served different
     * fields. NULL means the row predates 0063 and falls back to its template.
     */
    fieldsSchema: jsonb('fields_schema'),
    /**
     * The PDF this request was sent with. Falls back to the template's when
     * NULL; required for a request that has no template.
     */
    sourceDocumentPath: text('source_document_path'),
    docusealSubmissionId: integer('docuseal_submission_id'),
    externalId: text('external_id').notNull().unique(),
    status: text('status').notNull().default('pending'),
    sendEmail: boolean('send_email').notNull().default(false),
    /**
     * Each signer must enter a code emailed to their own address before they
     * can read or sign. The manager turns it on or off per request (0108).
     */
    requireCode: boolean('require_code').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    signedDocumentPath: text('signed_document_path'),
    auditCertificatePath: text('audit_certificate_path'),
    linkedDocumentId: bigint('linked_document_id', { mode: 'number' }).references(
      () => documents.id,
      { onDelete: 'set null' },
    ),
    messageSubject: text('message_subject'),
    signingOrder: text('signing_order').notNull().default('parallel'),
    documentHash: text('document_hash'),
    messageBody: text('message_body'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_esign_submissions_community').on(table.communityId),
    index('idx_esign_submissions_status').on(table.communityId, table.status),
  ],
);

// ---------------------------------------------------------------------------
// esign_signers
// ---------------------------------------------------------------------------

export const esignSigners = pgTable(
  'esign_signers',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    submissionId: bigint('submission_id', { mode: 'number' })
      .notNull()
      .references(() => esignSubmissions.id, { onDelete: 'cascade' }),
    docusealSubmitterId: integer('docuseal_submitter_id'),
    externalId: text('external_id').notNull().unique(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    name: text('name'),
    role: text('role').notNull(),
    slug: text('slug'),
    sortOrder: integer('sort_order').notNull().default(0),
    status: text('status').notNull().default('pending'),
    openedAt: timestamp('opened_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    signedValues: jsonb('signed_values'),
    prefilledFields: jsonb('prefilled_fields'),
    lastReminderAt: timestamp('last_reminder_at', { withTimezone: true }),
    reminderCount: integer('reminder_count').notNull().default(0),
    // The emailed code (0108). Only hashes are kept. Nothing here may leave the
    // server: send a projection of this row to a browser, never the row.
    /** A manager let this person through without a code. */
    codeWaivedAt: timestamp('code_waived_at', { withTimezone: true }),
    codeHash: text('code_hash'),
    codeExpiresAt: timestamp('code_expires_at', { withTimezone: true }),
    codeSentAt: timestamp('code_sent_at', { withTimezone: true }),
    /** Wrong tries at the code that is out now. */
    codeAttempts: integer('code_attempts').notNull().default(0),
    /** Codes the signer asked for, and wrong tries at any of them, since the last success or manager resend. */
    codeSends: integer('code_sends').notNull().default(0),
    codeFailures: integer('code_failures').notNull().default(0),
    /** SHA-256 of the token in the browser that entered the right code. */
    accessTokenHash: text('access_token_hash'),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_esign_signers_community').on(table.communityId),
    index('idx_esign_signers_submission').on(table.submissionId),
    index('idx_esign_signers_user').on(table.userId),
    index('idx_esign_signers_email').on(table.email),
  ],
);

// ---------------------------------------------------------------------------
// esign_events (append-only audit trail)
// ---------------------------------------------------------------------------

export const esignEvents = pgTable(
  'esign_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    submissionId: bigint('submission_id', { mode: 'number' })
      .notNull()
      .references(() => esignSubmissions.id, { onDelete: 'cascade' }),
    signerId: bigint('signer_id', { mode: 'number' }).references(
      () => esignSigners.id,
      { onDelete: 'set null' },
    ),
    eventType: text('event_type').notNull(),
    eventData: jsonb('event_data'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    webhookEventId: text('webhook_event_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // NO updatedAt, NO deletedAt — append-only
  },
  (table) => [
    index('idx_esign_events_community').on(table.communityId),
    index('idx_esign_events_submission').on(table.submissionId),
    index('idx_esign_events_webhook').on(table.webhookEventId),
  ],
);

// ---------------------------------------------------------------------------
// esign_consent
// ---------------------------------------------------------------------------

export const esignConsent = pgTable(
  'esign_consent',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    consentGiven: boolean('consent_given').notNull().default(true),
    consentText: text('consent_text').notNull(),
    /** `ESIGN_CONSENT_VERSION` when this consent was given (0109). Null before then. */
    consentVersion: text('consent_version'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    givenAt: timestamp('given_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('idx_esign_consent_active')
      .on(table.communityId, table.userId)
      .where(sql`${table.revokedAt} is null`),
  ],
);
