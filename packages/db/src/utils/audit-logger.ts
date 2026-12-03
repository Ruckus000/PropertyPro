/**
 * Audit Logger — logs compliance and security events to compliance_audit_log.
 *
 * P1-27b: Upgraded from console.log stub to actual DB inserts.
 * Uses raw db directly (not scoped client) since communityId is explicitly provided.
 */

import { db } from '../drizzle';
import { complianceAuditLog } from '../schema/compliance-audit-log';
import { stampAuditActorMetadata } from '../audit-actor';

/** Widened action union covering generic CRUD, user lifecycle, meeting, and domain events. */
export type AuditAction =
  | 'create' | 'update' | 'delete'                             // Generic CRUD
  | 'user_invited' | 'settings_changed'                        // User lifecycle
  | 'meeting_notice_posted' | 'meeting_minutes_approved'       // Meeting events
  | 'announcement_email_sent' | 'document_deleted'             // Domain events
  | 'document_accessed' | 'validation_failed'                  // Read-path + validation audit
  | 'notification_sent'                                        // Email notification dispatch (P2-41)
  | 'notification_delivery_partial'                            // Partial recipient delivery telemetry
  // E-sign audit actions — retained for native e-signature builder
  | 'esign_template_created' | 'esign_template_updated'        // E-sign template lifecycle
  | 'esign_template_archived' | 'esign_template_cloned'       // E-sign template actions
  | 'esign_submission_created' | 'esign_submission_completed'  // E-sign submission lifecycle
  | 'esign_submission_cancelled' | 'esign_reminder_sent'       // E-sign submission actions
  | 'esign_submission_finalize_retried'                        // E-sign manager re-ran finalization
  // A signer declined (or chose paper), and the signed copy could not be made.
  // Written with a null user: the signer may have no account, and a link proves no user id.
  | 'esign_submission_declined' | 'esign_submission_finalize_failed'
  | 'esign_signer_corrected' | 'esign_invitation_resent'       // E-sign sender fixed or re-invited a signer
  | 'esign_expiry_changed' | 'esign_link_revealed'             // E-sign sender moved the expiry or copied a link
  | 'esign_code_required' | 'esign_code_not_required'          // E-sign emailed code asked of everyone, or not
  | 'esign_code_waived' | 'esign_code_waiver_removed'          // E-sign one signer let through without a code
  | 'esign_code_resent'                                        // E-sign sender emailed a signer a code
  | 'esign_document_verified' | 'esign_consent_revoked'        // E-sign verification + consent
  | 'notice_consent_given' | 'notice_consent_withdrawn'       // Owner consent to electronic notice
  | 'esign_source_document_imported'                           // Library file copied into the e-sign prefix
  // Emergency broadcast audit actions (Phase 1B)
  | 'emergency_broadcast_created' | 'emergency_broadcast_sent'  // Broadcast lifecycle
  | 'emergency_broadcast_canceled'                               // Broadcast cancellation
  // Scheduled ("send later") alerts. `_missed` and `_failed` are written by the
  // scheduled-emergency-broadcasts cron with a null user (system actor).
  | 'emergency_broadcast_scheduled'
  | 'emergency_broadcast_missed' | 'emergency_broadcast_failed'
  // Election audit actions (Phase 1D)
  | 'election_created' | 'election_updated'                      // Election lifecycle
  | 'election_opened' | 'election_closed'                        // Election state transitions
  | 'election_certified' | 'election_canceled'                   // Election finalization
  | 'election_candidate_added' | 'election_candidate_removed'    // Candidate lifecycle
  | 'election_eligibility_snapshotted'                            // Eligibility snapshot
  | 'ballot_cast'                                                // Vote recorded
  | 'proxy_designated' | 'proxy_approved'                        // Proxy workflow
  | 'proxy_rejected' | 'proxy_revoked'                           // Proxy denial/revocation
  // FAQ & profile audit actions (Mobile Settings & Help)
  | 'faq.created' | 'faq.updated' | 'faq.deleted' | 'faq.reordered'
  | 'community.contact_updated' | 'profile.updated'
  // Access request audit actions (self-service resident signup)
  | 'access_request.approved' | 'access_request.denied'
  // Community join request audit actions (self-service community linking)
  | 'join_request.approved' | 'join_request.denied'
  // Community data export — a downloaded volume is a copy of the ENTIRE
  // association including resident PII, so it gets its own action rather than
  // being folded into 'document_accessed'. "Who downloaded the whole
  // association, and when" must be answerable on its own.
  | 'community_export_downloaded'
  // A fine imposed by a fining committee smaller than the statutory three,
  // after the person imposing it accepted the risk disclaimer. Its own action
  // so "who accepted it, and when" is one filter away in a dispute.
  | 'fining_committee_disclaimer_accepted'
  // Directory CSV export (units or residents) — names, emails and phones of
  // members leave the system in a file, so it is findable by name like the
  // community export. Metadata carries counts and columns, never the rows.
  | 'directory_exported'
  // A manager printed (or saved as PDF) the audit record for one person or
  // item. The printout can show who opened what, so like the exports above it
  // is findable by name. Metadata names the scope and the entry count.
  | 'audit_evidence_generated'
  // Community purge — the terminal, irreversible step of the deletion
  // lifecycle. Its own action for the same reason as the export above: the
  // audit UI filters on a free-text `action` box, and a board asking "when was
  // our site data destroyed" cannot usefully type 'update'. Recovery and
  // intervention stay on the generic 'update' — they are reversible.
  | 'community_purged'
  // Community cancellation via POST /communities/[id]/cancel — cancels the
  // Stripe subscription and soft-deletes the community in one step, outside
  // the deletion-request lifecycle, so it must be findable by name too.
  | 'community_canceled'
  // Support access audit actions
  | 'support_session_started' | 'support_session_ended'
  | 'support_consent_granted' | 'support_consent_revoked'
  // Compliance checklist audit actions
  | 'link_document' | 'unlink_document'                          // Document linking
  | 'mark_not_applicable' | 'mark_applicable'                    // Applicability toggling
  // Custom domain audit actions
  | 'custom_domain_set' | 'custom_domain_verified' | 'custom_domain_removed'
  // Website editor v3 Phase 7 — the urgent notice banner. This is the one
  // write in the product that goes public with no review step, so who posted
  // what, and when it came down, is the only after-the-fact record there is.
  | 'urgent_notice_set' | 'urgent_notice_cleared'
  // Website editor v3 Phase 8 — site settings + footer. Two actions, not one,
  // because these are two different decisions with two different reviewers: SEO
  // is a marketing choice, while the footer's opt-in statutory records line is
  // one an association's counsel may need to account for.
  | 'site_settings_updated' | 'site_footer_updated'
  // Website builder v4 — the site's look (template, colours, fonts) saved as a
  // draft. Publishing it is recorded on the publish audit row.
  | 'site_design_draft_saved'
  // Portfolio template audit actions
  | 'portfolio_template_created' | 'portfolio_template_renamed' | 'portfolio_template_deleted'
  | 'portfolio_template_applied'
  // Role-simplification (v3): root-offboarding flag (Phase 2a)
  | 'root_pending_deletion'
  // Same event, but for a community where NO property_manager remains who could
  // claim root. Distinct action (not a metadata flag) so the admin rootless
  // report can filter for the cases needing the two-step break-glass —
  // `reassignRootOp` requires the target to already be a property_manager, so
  // these have no self-service recovery. R3-03b / issue #924.
  | 'root_pending_deletion_no_successor'
  // Role-simplification (v3): claim-root flow (Phase 2b)
  | 'root_claimed' | 'root_claim_disputed' | 'root_reassigned' | 'root_transferred'
  // Role-simplification (v3): role-management actions (Phase 2c)
  | 'role_assigned' | 'role_revoked' | 'designation_set' | 'designation_cleared'
  // Out-of-band repair of production data, applied directly against the database
  // (Supabase MCP `execute_sql`) rather than through an app mutation.
  //
  // This exists because the 2026-08-09 sweep that soft-deleted four communities
  // wrote NOTHING here. With no record of who, when or why, the resulting
  // "I cannot log in" report had to be diagnosed by inference from orphaned rows.
  // A repair that leaves no trace is indistinguishable from a bug.
  //
  // Three rules for the payload, all forced by the table's own properties:
  //   - `userId` is null. There is no acting user; AuditEntry renders "System".
  //   - old_values/new_values carry the CHANGED COLUMNS ONLY. Never a secret,
  //     never a credential, never a token. This table is append-only
  //     (compliance_audit_log_append_only_guard) and readable by every manager of
  //     the community, so anything written here can never be redacted.
  //   - metadata should name the reason and a reference (PR/issue), because the
  //     whole point is that a later reader can reconstruct intent.
  //
  // The repair and this entry belong in ONE statement — see the "Prod data
  // repairs" section of .claude/rules/migration-safety.md for the CTE template.
  | 'data_repair';

export interface AuditEventParams {
  userId: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  communityId: number;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

/**
 * Either the package-level `db` or a Drizzle transaction handle — anything with
 * the `insert()` that {@link logAuditEvent} uses.
 */
export type AuditExecutor = {
  insert: typeof db.insert;
};

/**
 * Log an audit event by INSERTing into compliance_audit_log.
 *
 * Called from mutation handlers across the application.
 * Throws on database error — callers should handle or let it propagate
 * so that unaudited mutations do not silently succeed.
 *
 * @invariant Requires a privileged DB connection (postgres or service_role) to satisfy
 * the pp_audit_insert RLS policy, which blocks INSERT for authenticated-role connections.
 * This invariant is satisfied by the `db` instance (drizzle.ts), which connects via
 * DATABASE_URL as the postgres superuser. Do NOT call from a Supabase anon/authenticated
 * client — the INSERT will be blocked by RLS with no error surfaced to the caller.
 *
 * @param executor - Optional executor (`db` by default). Pass the transaction
 *   handle from a `db.transaction(async (tx) => ...)` callback so the audit row
 *   commits or rolls back with the change it records. Without it, a mutation
 *   that commits and a request that then dies leaves a change with no audit
 *   entry. Same shape as `insertNotifications`'s executor.
 */
export async function logAuditEvent(
  params: AuditEventParams,
  executor: AuditExecutor = db,
): Promise<void> {
  await executor.insert(complianceAuditLog).values({
    userId: params.userId,
    communityId: params.communityId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    oldValues: params.oldValues ?? null,
    newValues: params.newValues ?? null,
    // Support-session attribution (`metadata.support`) is merged from the
    // request-scoped audit actor — see ../audit-actor.ts. A no-op outside a
    // support session, so the row is unchanged there.
    metadata: stampAuditActorMetadata(params.metadata ?? null) ?? null,
  });
}
