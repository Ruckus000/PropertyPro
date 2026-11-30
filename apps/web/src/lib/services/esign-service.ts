/**
 * Core e-sign service — template CRUD, submission lifecycle, signing flow, consent.
 *
 * Follows the violations-service.ts pattern:
 * - Typed interfaces for all records and inputs
 * - All tenant queries via createScopedClient(communityId)
 * - Audit events via logAuditEvent
 * - Signing flow uses unscoped DB reads for public token lookup, scoped client for mutations
 *
 * Module layout (SVC-08): each banner section of this file now lives in its own
 * module under `./esign/`, and this file is the public barrel — it re-exports
 * exactly the names it exported before, so no importer (and no `vi.mock` of
 * this path) changes. Module-private helpers stay un-re-exported.
 *
 *   esign/types.ts — Record and input interfaces
 *   esign/helpers.ts — Helpers shared by the other e-sign modules (module-private to the esign/ directory)
 *   esign/templates.ts — Template CRUD
 *   esign/submissions.ts — Submission lifecycle (incl. getSubmission / cancelSubmission / sendReminder, which sat below the my-pending banner in the monolith)
 *   esign/my-pending.ts — My-pending: user-scoped pending signers (dashboard widget / non-admin view)
 *   esign/signing.ts — Signing flow (token-authenticated)
 *   esign/completion.ts — Completion logic (only `finalizeSubmission` is re-exported)
 *   esign/signed-copy.ts — A signer's own download of the signed document
 *   esign/notifications.ts — Every email a request sends and the record of it (internal)
 *   esign/consent.ts — Consent management
 */
export type {
  EsignTemplateRecord,
  EsignSubmissionRecord,
  EsignSignerRecord,
  EsignEventRecord,
  CreateTemplateInput,
  UpdateTemplateInput,
  CreateSubmissionInput,
  SubmitSignatureInput,
  SubmitSignatureResult,
} from './esign/types';
export {
  createTemplate,
  listTemplates,
  getTemplate,
  updateTemplate,
  archiveTemplate,
  cloneTemplate,
} from './esign/templates';
export type {
  EsignListSigner,
  EsignSubmissionListRow,
  SubmissionDelivery,
} from './esign/submissions';
export {
  createSubmission,
  listSubmissions,
  listSubmissionsWithSigners,
  getSubmission,
  cancelSubmission,
  findReplayedSubmission,
  sendReminder,
} from './esign/submissions';
export type {
  MyPendingSignerRecord,
} from './esign/my-pending';
export {
  listMyPendingSigners,
  listMyPendingForActor,
} from './esign/my-pending';
export {
  getSignerContext,
  signerContextCanAct,
  submitSignature,
  declineSigning,
} from './esign/signing';
export { createSignedCopyLink, getSignedCopyInfo } from './esign/signed-copy';
export { isLongClosed, resolveRequestSender } from './esign/notifications';
export { finalizeSubmission } from './esign/completion';
export {
  getConsentStatus,
  revokeConsent,
} from './esign/consent';
