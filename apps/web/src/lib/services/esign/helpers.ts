/**
 * E-sign service — Helpers shared by the other e-sign modules (module-private to the esign/ directory).
 *
 * Moved verbatim from `esign-service.ts` (SVC-08). Unlike the other esign/
 * modules, the `esign-service` barrel does NOT re-export anything from this
 * file: it is consumed only by sibling e-sign modules — `esign/templates.ts`, `esign/submissions.ts` and `esign/signing.ts` —
 * via a relative import. Code outside `lib/services/esign/` should not import it.
 */
import crypto from 'node:crypto';
import { type EsignSigner } from '@propertypro/email';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import { type EsignFieldDefinition, type EsignFieldsSchema, type EsignSubmissionStatus } from '@propertypro/shared';
import { BadRequestError } from '@/lib/api/errors';
import { formatSigningDate, parseIsoDate } from './dates';
import { cleanSignerText } from './text';
import { ESIGN_IMAGE_MAX_CHARS, ESIGN_PNG_DATA_URL_PREFIX } from './image-limits';
import {
  type EsignSignerRecord,
  type EsignSubmissionRecord,
  type EsignTemplateRecord,
  type SubmitSignatureInput,
} from './types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = Record<string, any>;

export function generateExternalId(): string {
  return crypto.randomUUID();
}

export function generateSigningSlug(): string {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
}

/** Most fields one document may carry: every one is laid out and drawn at signing time. */
const ESIGN_MAX_FIELDS = 500;

/** A `processing` claim older than this is a worker that died, so it can be retaken or cancelled. */
export const STALE_PROCESSING_MS = 2 * 60_000;

export function validateFieldsSchema(schema: EsignFieldsSchema): void {
  if (schema.version !== 1) {
    throw new BadRequestError('Unsupported fields schema version');
  }
  if (schema.fields.length > ESIGN_MAX_FIELDS) {
    throw new BadRequestError(`A document can have at most ${ESIGN_MAX_FIELDS} fields. Remove some and try again.`);
  }
  // A signed value is filed under its field's id. An id that is empty, repeated
  // or `__proto__` would file one signer's mark under another field's name.
  const seenIds = new Set<string>();
  for (const field of schema.fields) {
    if (typeof field.id !== 'string' || field.id.trim().length === 0 || field.id === '__proto__') {
      throw new BadRequestError('Every field needs its own id. Reload the editor and try again.');
    }
    if (seenIds.has(field.id)) {
      throw new BadRequestError('Two fields share the same id. Reload the editor and try again.');
    }
    seenIds.add(field.id);
  }
  for (const field of schema.fields) {
    if (field.x < 0 || field.x > 100 || field.y < 0 || field.y > 100) {
      throw new BadRequestError(`Field ${field.id}: x/y must be between 0 and 100`);
    }
    if (field.width <= 0 || field.width > 100 || field.height <= 0 || field.height > 100) {
      throw new BadRequestError(`Field ${field.id}: width/height must be between 0 and 100`);
    }
    if (field.x + field.width > 100 || field.y + field.height > 100) {
      throw new BadRequestError(`Field ${field.id}: field extends beyond page bounds`);
    }
    if (!schema.signerRoles.includes(field.signerRole)) {
      throw new BadRequestError(`Field ${field.id}: signerRole "${field.signerRole}" not in template roles`);
    }
  }
}

function hasRenderableSourceDocument(
  template: Pick<EsignTemplateRecord, 'sourceDocumentPath'>,
): boolean {
  return (
    typeof template.sourceDocumentPath === 'string' &&
    template.sourceDocumentPath.trim().length > 0
  );
}

export function requireRenderableSourceDocument(
  template: Pick<EsignTemplateRecord, 'sourceDocumentPath'>,
): void {
  if (!hasRenderableSourceDocument(template)) {
    throw new BadRequestError(
      'Template must have a source PDF before it can be sent for signing',
    );
  }
}

function getEffectiveSubmissionStatus(
  submission: Pick<EsignSubmissionRecord, 'status' | 'expiresAt'>,
): EsignSubmissionStatus {
  if (
    submission.status === 'pending' &&
    submission.expiresAt &&
    new Date(submission.expiresAt).getTime() < Date.now()
  ) {
    return 'expired';
  }

  return submission.status as EsignSubmissionStatus;
}

export function withEffectiveStatus<T extends EsignSubmissionRecord>(
  submission: T,
): T & { effectiveStatus: EsignSubmissionStatus } {
  return {
    ...submission,
    effectiveStatus: getEffectiveSubmissionStatus(submission),
  };
}

function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/$/, '')}`;
  }

  return 'http://localhost:3000';
}

export function buildSigningUrl(
  submissionExternalId: string,
  slug: string,
): string {
  return `${getAppBaseUrl()}/sign/${submissionExternalId}/${slug}`;
}

/** The zone an email falls back to when the community's own is not one the runtime knows. */
const FALLBACK_TIME_ZONE = 'America/New_York';

/**
 * Format a date for an email in the community's zone. A zone name Intl does not
 * recognise throws, and an email must never be lost over its date line.
 */
function formatInZone(date: Date, options: Intl.DateTimeFormatOptions, timeZone?: string | null): string {
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, ...(timeZone ? { timeZone } : {}) }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: FALLBACK_TIME_ZONE }).format(date);
  }
}

/**
 * The signing order as the invitation / reminder email shows it.
 *
 * Every other signer on the submission is listed by NAME and role only — never
 * by email address, which would disclose one signer's contact details to the
 * rest. A signer with no name is shown by their role, as the in-app signer list
 * does. `recipientId` marks the reader's own row, which reads "Awaiting you"
 * only when it is actually their turn — the same `findBlockingPriorSigner` rule
 * the signing page, the Awaiting-you panel and `sendReminder` all apply. In a
 * one-after-another request a signer is emailed when their turn comes, but a
 * reminder or a late read can find the order has moved, so a row reads
 * Pending until the ones ahead of it have signed.
 */
export function toEmailSigningOrder(
  signers: ReadonlyArray<Pick<EsignSignerRecord, 'id' | 'name' | 'email' | 'role' | 'sortOrder' | 'status' | 'completedAt'>>,
  recipientId: number,
  signingOrder: string,
  timeZone?: string | null,
): EsignSigner[] {
  const recipient = signers.find((candidate) => candidate.id === recipientId);
  const recipientsTurn =
    recipient !== undefined && findBlockingPriorSigner(signingOrder, signers, recipient) === null;

  const humanRole = (role: string) => {
    const words = role.replace(/_/g, ' ').trim();
    return words ? words[0]!.toUpperCase() + words.slice(1) : undefined;
  };

  return [...signers]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((candidate) => {
      const role = humanRole(candidate.role);
      const isRecipient = candidate.id === recipientId;
      const name = candidate.name?.trim() || (isRecipient ? candidate.email : role) || 'Signer';
      if (candidate.status === 'completed') {
        return {
          name,
          role,
          status: 'signed' as const,
          signedAt: candidate.completedAt
            ? formatInZone(new Date(candidate.completedAt), { month: 'short', day: 'numeric' }, timeZone)
            : undefined,
        };
      }
      return {
        name,
        role,
        status: isRecipient && recipientsTurn ? ('awaiting_you' as const) : ('pending' as const),
      };
    });
}

export function formatReminderExpiresAt(
  expiresAt: Date | null,
  timeZone?: string | null,
): string | undefined {
  if (!expiresAt) {
    return undefined;
  }

  return formatInZone(new Date(expiresAt), { dateStyle: 'long', timeStyle: 'short' }, timeZone);
}

const FIELD_TYPE_NAMES: Record<string, string> = {
  signature: 'Signature',
  initials: 'Initials',
  date: 'Date',
  date_entry: 'Date',
  text: 'Text field',
  checkbox: 'Checkbox',
};

/** What a signer calls this field: its label, or its kind and page. Never its id. */
export function describeField(field: Pick<EsignFieldDefinition, 'type' | 'label' | 'page'>): string {
  const label = field.label?.trim();
  if (label) return label;
  return `${FIELD_TYPE_NAMES[field.type] ?? 'Field'} on page ${field.page + 1}`;
}

const ESIGN_MAX_TEXT_LENGTH = 1000;
/** All the text one signer may submit at once; laying it out costs time in proportion. */
const ESIGN_MAX_TOTAL_TEXT = 10_000;

export interface SignedValueOptions {
  /** The moment of signing, which every `date` field is stamped with. */
  now?: Date;
  /** The community's time zone, which decides what calendar day "today" is. */
  timeZone?: string;
}

/**
 * Check what a signer submitted against the layout they were sent, and return
 * what to store: empty optional values dropped, `date` fields stamped by the
 * server with the signing date (a client-sent date is ignored), text tidied.
 * Every message names the field by its label, never by its id.
 */
export function validateSignedValuesForSigner(
  signer: Pick<EsignSignerRecord, 'role'>,
  /**
   * The layout the request was SENT with, resolved by `getSignerContext`.
   * Validating against the template as it stands now would reject a signer
   * whose fields were edited away after they were sent the link.
   */
  fieldsSchema: EsignFieldsSchema | null,
  signedValues: SubmitSignatureInput['signedValues'],
  options: SignedValueOptions = {},
): SubmitSignatureInput['signedValues'] {
  if (!fieldsSchema) {
    throw new BadRequestError('Template has no field definitions');
  }

  const signerFields = fieldsSchema.fields.filter(
    (field) => field.signerRole === signer.role,
  );

  if (signerFields.length === 0) {
    throw new BadRequestError('No fields are assigned to this signer');
  }

  const now = options.now ?? new Date();
  const signerFieldsById = new Map(signerFields.map((field) => [field.id, field]));
  if (signerFieldsById.size !== signerFields.length) {
    throw new BadRequestError(
      'This document is set up incorrectly, so it cannot be signed. Ask the sender to send it again.',
    );
  }
  // Keyed with a Map and written out at the end, so no field id can be read as
  // an object key with a special meaning.
  const accepted = new Map<string, SubmitSignatureInput['signedValues'][string]>();
  const seenFieldIds = new Set<string>();
  let totalText = 0;

  for (const entry of Object.values(signedValues)) {
    const field = signerFieldsById.get(entry.fieldId);

    if (!field) {
      throw new BadRequestError(
        'Part of what you submitted does not belong to this document. Reload the page and try again.',
      );
    }

    if (seenFieldIds.has(entry.fieldId)) {
      throw new BadRequestError(
        `"${describeField(field)}" was submitted more than once. Reload the page and try again.`,
      );
    }
    seenFieldIds.add(entry.fieldId);

    if (entry.type !== field.type) {
      throw new BadRequestError(
        `"${describeField(field)}" was not filled in the way this document expects. Reload the page and try again.`,
      );
    }

    // The server stamps every date-signed field below, whatever the client sent.
    if (field.type === 'date') continue;

    const label = describeField(field);
    let value = typeof entry.value === 'string' ? entry.value : '';

    if (field.type === 'signature' || field.type === 'initials') {
      if (value.length === 0) continue;
      if (!value.startsWith(ESIGN_PNG_DATA_URL_PREFIX) || value.length > ESIGN_IMAGE_MAX_CHARS) {
        throw new BadRequestError(
          `Your ${field.type === 'initials' ? 'initials' : 'signature'} for "${label}" could not be used. Draw it again and try again.`,
        );
      }
    } else if (field.type === 'checkbox') {
      if (value !== 'true' && value !== 'checked') continue;
    } else if (field.type === 'date_entry') {
      value = value.trim();
      if (value.length === 0) continue;
      if (!parseIsoDate(value)) {
        throw new BadRequestError(`"${label}" needs a real date. Pick one from the calendar.`);
      }
    } else {
      value = cleanSignerText(value);
      if (value.length === 0) continue;
      if (value.length > ESIGN_MAX_TEXT_LENGTH) {
        throw new BadRequestError(
          `"${label}" is too long. Use ${ESIGN_MAX_TEXT_LENGTH} characters or fewer.`,
        );
      }
      totalText += value.length;
      if (totalText > ESIGN_MAX_TOTAL_TEXT) {
        throw new BadRequestError(
          `There is too much text. Keep all your text fields to ${ESIGN_MAX_TOTAL_TEXT.toLocaleString('en-US')} characters together.`,
        );
      }
    }

    accepted.set(field.id, { fieldId: field.id, type: field.type, value, signedAt: entry.signedAt });
  }

  for (const field of signerFields) {
    if (field.type !== 'date') continue;
    accepted.set(field.id, {
      fieldId: field.id,
      type: 'date',
      value: formatSigningDate(now, options.timeZone ?? 'UTC'),
      signedAt: now.toISOString(),
    });
  }

  for (const field of signerFields) {
    if (field.required && !accepted.has(field.id)) {
      throw new BadRequestError(`"${describeField(field)}" is required.`);
    }
  }

  return Object.fromEntries(accepted);
}

/** Map a snake_case Supabase row to camelCase for our interfaces. */
function mapSignerRow(row: AnyRow): EsignSignerRecord {
  return {
    id: row.id,
    communityId: row.community_id,
    submissionId: row.submission_id,
    externalId: row.external_id,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    slug: row.slug,
    sortOrder: row.sort_order ?? 0,
    status: row.status,
    openedAt: row.opened_at,
    completedAt: row.completed_at,
    signedValues: row.signed_values,
    lastReminderAt: row.last_reminder_at ?? null,
    reminderCount: row.reminder_count ?? 0,
    createdAt: row.created_at,
  };
}

function mapSubmissionRow(row: AnyRow): EsignSubmissionRecord {
  return withEffectiveStatus({
    id: row.id,
    communityId: row.community_id,
    templateId: row.template_id,
    fieldsSchema: row.fields_schema ?? null,
    sourceDocumentPath: row.source_document_path ?? null,
    externalId: row.external_id,
    status: row.status,
    signingOrder: row.signing_order ?? 'parallel',
    documentHash: row.document_hash,
    sendEmail: row.send_email,
    expiresAt: row.expires_at,
    completedAt: row.completed_at,
    signedDocumentPath: row.signed_document_path,
    messageSubject: row.message_subject,
    messageBody: row.message_body,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapTemplateRow(row: AnyRow): EsignTemplateRecord {
  return {
    id: row.id,
    communityId: row.community_id,
    externalId: row.external_id,
    name: row.name,
    description: row.description,
    sourceDocumentPath: row.source_document_path,
    templateType: row.template_type,
    fieldsSchema: row.fields_schema,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
