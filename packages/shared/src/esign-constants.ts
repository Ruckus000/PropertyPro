/**
 * E-signature shared types and constants.
 *
 * NOTE: These constants are retained for the upcoming native e-signature builder.
 * The DocuSeal CE integration has been removed. DocuSeal-specific helpers
 * (external ID builders, folder name builder) have been deleted.
 *
 * Used across web app, API routes, and shared packages.
 */

// ---------------------------------------------------------------------------
// Template types
// ---------------------------------------------------------------------------

export const ESIGN_TEMPLATE_TYPES = [
  'proxy',
  'consent',
  'lease_addendum',
  'maintenance_auth',
  'violation_ack',
  'assessment_agreement',
  'custom',
] as const;
export type EsignTemplateType = (typeof ESIGN_TEMPLATE_TYPES)[number];

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

export const ESIGN_TEMPLATE_STATUSES = ['active', 'archived'] as const;
export type EsignTemplateStatus = (typeof ESIGN_TEMPLATE_STATUSES)[number];

export const ESIGN_SUBMISSION_STATUSES = [
  'pending',
  'processing',
  'completed',
  'processing_failed',
  'declined',
  'expired',
  'cancelled',
] as const;
export type EsignSubmissionStatus = (typeof ESIGN_SUBMISSION_STATUSES)[number];

export const ESIGN_SIGNER_STATUSES = [
  'pending',
  'opened',
  'completed',
  'declined',
] as const;

// ---------------------------------------------------------------------------
// Event types
// ---------------------------------------------------------------------------

export const ESIGN_EVENT_TYPES = [
  'created',
  'sent',
  'opened',
  'signed',
  'completed',
  'declined',
  'expired',
  'cancelled',
  'reminder_sent',
  'consent_given',
  'consent_revoked',
  'verified',
  'downloaded',
  'signer_completed',
  'submission_completed',
  'submission_processing_failed',
  'invitation_sent',
  'invitation_failed',
  'notice_sent',
  'notice_failed',
  'signed_copy_downloaded',
  // The emailed code
  'code_required',
  'code_not_required',
  'code_sent',
  'code_send_failed',
  'code_failed',
  'code_verified',
  'code_waived',
  'code_waiver_removed',
  // What the sender can do to a request that is out
  'signer_corrected',
  'expiry_changed',
  'link_revealed',
  // The signed PDF filed in Documents as a managers-only record
  'filed_in_documents',
  'filing_failed',
] as const;

/** A code emailed to a signer is good for this long. */
export const ESIGN_CODE_MINUTES = 10;

/** The shortest time between two codes to one person. */
export const ESIGN_CODE_RESEND_SECONDS = 60;

/** Entering the right code opens the document in that browser for this long. */
export const ESIGN_ACCESS_HOURS = 12;

/** How long after completion a signer's own link still downloads the signed copy. */
export const ESIGN_COPY_LINK_DAYS = 30;

// E-sign management authorization is enforced at the route layer via
// `requirePermission('esign', 'write')` (checkPermissionV2), not a static
// role list. The former `ESIGN_ELEVATED_ROLES` legacy-vocabulary constant was
// unused in production (asserted only by its own test) and was removed in the
// role-v3 Phase 4.4 bridge drain (ADR-006).

// ---------------------------------------------------------------------------
// UETA consent text
// ---------------------------------------------------------------------------

/**
 * Names the consent sentence and the disclosure below, together. Change either
 * one and this must change too: it is stored with every consent, so a record can
 * always say which words were shown. The page sends it back with the signature
 * and the server refuses a page showing older words.
 */
export const ESIGN_CONSENT_VERSION = '2026-12-02';

/**
 * Shown before the first field: one entry for each item of ESIGN §7001(c) that
 * applies to one document signed from an emailed link. Every sentence must be
 * something the product does today. Written without an attorney; it lowers
 * risk and is not legal advice.
 */
export const ESIGN_DISCLOSURE: ReadonlyArray<{ heading: string; body: string }> = [
  {
    heading: 'You can sign on paper instead',
    body:
      'You do not have to sign electronically. Choose "Sign on paper instead" and we tell the ' +
      'association. This electronic request then ends, and the association will need to arrange ' +
      'a paper copy with you.',
  },
  {
    heading: 'What you are agreeing to',
    body: 'Signing electronically covers only this document, not other documents or later requests.',
  },
  {
    heading: 'Changing your mind',
    body:
      'Until you choose Finish, you can stop: choose "Sign on paper instead" or Decline. After you ' +
      'finish, this page cannot undo your signature.',
  },
  {
    heading: 'If your email address changes',
    body:
      'Tell the person who sent this request. They can correct your address and send you a new link.',
  },
  {
    heading: 'Getting a copy',
    body:
      `After everyone signs, you can download the signed copy from your link for ${ESIGN_COPY_LINK_DAYS} ` +
      'days. For a paper copy, ask the association. PropertyPro does not charge for copies; ask the ' +
      'association whether it does.',
  },
  {
    heading: 'What you need',
    body:
      'An internet connection, a current web browser (such as Safari, Chrome, Edge or Firefox), and ' +
      'the email address this request was sent to. To keep a copy, a way to open and save a PDF file.',
  },
];

/**
 * The sentence a signer agrees to. It must promise nothing the product cannot
 * do: an earlier version offered withdrawal "at any time" and a paper process,
 * and neither existed for someone signing from an emailed link.
 */
export const ESIGN_CONSENT_TEXT =
  'I have read "About signing electronically" above. I can open and read this document on this ' +
  'device, and I agree to sign it electronically, under the Florida Uniform Electronic Transaction ' +
  'Act (§668.50, Florida Statutes) and the federal Electronic Signatures in Global and National ' +
  'Commerce Act (ESIGN Act).';

// ---------------------------------------------------------------------------
// Signing orders
// ---------------------------------------------------------------------------

export const ESIGN_SIGNING_ORDERS = ['parallel', 'sequential'] as const;
export type EsignSigningOrder = (typeof ESIGN_SIGNING_ORDERS)[number];

// ---------------------------------------------------------------------------
// Field types and schema
// ---------------------------------------------------------------------------

/**
 * `date` is the DATE SIGNED: the server stamps it and nobody types it.
 * `date_entry` is any other date (a meeting, a deadline), which the signer picks.
 */
export const ESIGN_FIELD_TYPES = [
  'signature',
  'initials',
  'date',
  'date_entry',
  'text',
  'checkbox',
] as const;
export type EsignFieldType = (typeof ESIGN_FIELD_TYPES)[number];

/** A single placeable field on a PDF template page. */
export interface EsignFieldDefinition {
  id: string;               // client-generated UUID
  type: EsignFieldType;
  signerRole: string;        // which signer fills this field
  page: number;              // 0-indexed page number
  /** All position/size values are percentages (0-100) relative to the
   *  pdfjs-dist rendered viewport at scale=1 (CropBox).
   *  The PDF service translates to absolute MediaBox points when embedding. */
  x: number;
  y: number;
  width: number;
  height: number;
  required: boolean;
  label?: string;
}

export interface EsignFieldsSchema {
  version: 1;
  fields: EsignFieldDefinition[];
  signerRoles: string[];
}

// ---------------------------------------------------------------------------
// Reminder limits
// ---------------------------------------------------------------------------

export const ESIGN_MAX_REMINDERS = 3;
