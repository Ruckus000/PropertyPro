/**
 * The one way to record a privileged platform-admin action.
 *
 * ## Why this exists
 *
 * Before this, `apps/admin` had FIVE competing logging idioms — raw
 * `compliance_audit_log` inserts (in two different flavours, one
 * fire-and-forget and one that 500s the request), a single dynamically-imported
 * `logAuditEvent`, `support_access_log`, `conversion_events`, and
 * `console.error` — and eleven privileged mutations that wrote nothing at all.
 * There was no record of who granted platform admin, who hard-deleted a tenant,
 * or who un-deleted one.
 *
 * ## Why not `logAuditEvent` from `@propertypro/db`
 *
 * Three independent blockers, any one of which is disqualifying:
 *
 * 1. Its `communityId` is a required non-null `number`. Platform-level actions
 *    (granting/revoking admin) have no community at all.
 * 2. Its `action` is a closed ~90-member union, none of which are platform
 *    actions, and it targets `compliance_audit_log` — the statutory,
 *    tenant-visible §718.111(12) trail. Operator activity does not belong there.
 * 3. It goes through Drizzle, whose module throws at import time when
 *    `DATABASE_URL` is unset. Admin's entire data layer is the service-role
 *    PostgREST client; the one pre-existing `logAuditEvent` call site uses a
 *    *dynamic* import purely to defer that throw to request time.
 *
 * ## Failure semantics
 *
 * Throws by default. An unrecorded admin-grant, tenant-delete or free-access
 * grant is worse than a failed one — if we cannot write the audit entry, the
 * caller should not report success. Callers that genuinely prefer availability
 * over the record pass `bestEffort: true`, which downgrades to a Sentry
 * capture naming the actor and the target by id. Today that is the file upload,
 * a deletion-request recovery that has already committed (a 500 there
 * would read as "not recovered"), `demo_created` (a 500 after seeding
 * invites a retry that seeds a second demo), and an agent-written
 * `support_thread_note_added` (a 500 after the insert invites a duplicate note).
 *
 * Call this AFTER the mutation succeeds, so a failed mutation is never recorded
 * as done. The one exception is the demo hard-delete, which destroys the
 * community it is reporting on — capture `oldValues` first, write the entry
 * after, and rely on the table's `ON DELETE SET NULL`.
 */
import { createAdminClient } from '@propertypro/db/supabase/admin';
import * as Sentry from '@sentry/nextjs';
import type { PlatformAdminUser } from '@/lib/auth/platform-admin';

/**
 * Platform-admin actions. Typed here rather than as a pg enum so adding one
 * does not require a migration.
 */
export type AdminAuditAction =
  // Platform admin roster — no community
  | 'platform_admin_added'
  | 'platform_admin_removed'
  // Community membership
  | 'member_role_changed'
  | 'member_removed'
  // Branding (a REAL community — the demo equivalents are below)
  | 'community_branding_changed'
  // Demo lifecycle
  | 'demo_created'
  | 'demo_deleted'
  | 'demo_community_changed'
  | 'demo_branding_changed'
  // Access plans (free access grants — money)
  | 'access_plan_granted'
  | 'access_plan_revoked'
  | 'access_plan_extended'
  // Account/community deletion lifecycle
  | 'deletion_request_intervened'
  | 'deletion_request_recovered'
  // A recovery that stopped part way; metadata names the failed stage.
  | 'deletion_request_recover_failed'
  // Site templates
  | 'site_template_reset'
  | 'site_template_restored'
  // Settings
  | 'community_settings_changed'
  // Storage
  | 'file_uploaded'
  // Platform support inbox. Both log with communityId: null — a support thread
  // belongs to no community, which is the case that column is nullable for.
  //
  // A reply is outbound communication to an external party under a
  // PropertyPro address, so it is audited without exception. A status change
  // is the triage trail. Internal notes written in the console are
  // deliberately NOT logged here: the note row already carries author_user_id
  // and created_at, so it is self-auditing. A note written through the agent
  // API IS logged (`support_thread_note_added`, metadata `via: 'agent_api'`),
  // because its row names the owner as author and nothing else would show
  // the agent wrote it.
  | 'support_thread_replied'
  | 'support_thread_status_changed'
  | 'support_thread_note_added'
  // Hard delete. The cascade also destroys the thread's internal notes, whose
  // rows are their own audit trail — so this entry is the last record that the
  // conversation existed. It carries the address and counts, never content.
  | 'support_thread_deleted'
  // A contact@ thread converted into a marketing_leads row. Community-less —
  // a lead has no community yet, which is the entire point of the table.
  | 'lead_created_from_thread'
  // Platform support tickets (0072). `communityId` is the ticket's own
  // `community_id` when it has one and null otherwise — a ticket about a
  // broken deploy or a billing backlog belongs to no community, which is why
  // that column is nullable on both the ticket and this log.
  //
  // Ticket NOTES are deliberately absent, for the same reason inbox notes are:
  // the `support_ticket_events` row already carries `actor_user_id` and
  // `created_at`, so it is self-auditing, and a second write would duplicate
  // the record for no recall benefit.
  | 'ticket_created'
  | 'ticket_updated'
  // A scheduled job fired by hand from the Health board. `communityId: null` —
  // a cron job belongs to no community.
  //
  // This one is audited for a different reason than the rest: every other entry
  // records a change to OUR data, while this records the console causing a
  // privileged endpoint on the WEB app to run. `/api/v1/internal/*` routes
  // authenticate with the platform-wide `CRON_SECRET` and their own work is
  // audited per-community at best, so without this entry there is no record
  // anywhere of who made `expire-demos` or `late-fee-processor` run off-schedule.
  | 'cron_job_retried'
  // The five Stripe subscription actions (wave 3 slice 3c). These are the only
  // entries in this union that MOVE MONEY — a plan change invoices the proration
  // immediately, a cancel stops collection — so the trail is the only record
  // linking a charge on a customer's card to the operator who caused it. Stripe's
  // own dashboard shows the change; it does not show who in this console made it.
  //
  // `communityId` is always the affected community, never null: unlike a support
  // ticket or a cron job, a subscription belongs to exactly one. `resourceId` is
  // the `sub_…` id, so the row joins to Stripe without a second lookup, and
  // `oldValues`/`newValues` carry only the fields that changed — never a
  // subscription dump, because this table is append-only and manager-readable.
  | 'subscription_plan_changed'
  | 'subscription_trial_extended'
  | 'subscription_coupon_applied'
  // Pause and resume are ONE route and one Stripe field, but two entries. A
  // single name for both made `where action = 'subscription_paused'` return
  // resumes as well, and this table is append-only, so the row could never be
  // relabelled. The direction is the action, not a boolean inside the payload.
  | 'subscription_paused'
  | 'subscription_resumed'
  | 'subscription_canceled'
  // Web push, one entry per BROWSER registered or dropped (wave 4). Recorded
  // because the set of devices that receive platform alerts is operational
  // state someone may later need to explain — "why did nobody see the error
  // spike" is answered by this trail. `communityId: null`; a push subscription
  // belongs to an operator, not a community.
  //
  // The payload carries the push service's ORIGIN and nothing else. The
  // endpoint path plus `p256dh`/`auth` are together enough to deliver a
  // notification to that operator's device, and this table is append-only, so
  // a leak here could never be redacted.
  | 'push_subscription_added'
  | 'push_subscription_removed';

export interface LogAdminActionParams {
  /** The `requirePlatformAdmin()` return value — carries id AND email. */
  admin: Pick<PlatformAdminUser, 'id' | 'email'>;
  action: AdminAuditAction;
  resourceType: string;
  resourceId?: string | number | null;
  /**
   * Null/omitted for genuinely platform-level actions. This is the column that
   * no existing audit table could provide.
   */
  communityId?: number | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  /**
   * Swallow write failures (report to Sentry instead of throwing). Reserve this
   * for actions where losing the record is preferable to failing the request.
   */
  bestEffort?: boolean;
}

/**
 * Thrown when the audit write fails and the caller did not opt into
 * `bestEffort`.
 *
 * The message deliberately states that the OPERATION SUCCEEDED. Every caller
 * logs after its mutation has already committed, so by the time this is thrown
 * the admin has been added / the tenant deleted / the grant issued. An operator
 * who reads a bare "500" after a destructive action will reasonably retry it —
 * which for the demo hard-delete means attempting to destroy a community twice.
 * The distinction has to be in the text, because `withAdminErrorHandler` maps
 * this to a generic INTERNAL_ERROR envelope.
 *
 * The most likely cause in practice is migration 0052 not yet being applied:
 * prod migrations are applied MANUALLY and `deploy.yml` auto-deploys on CI
 * success, so shipping this code first makes every wired mutation throw here.
 * That is why 0052 is expand-before-code.
 */
export class AdminAuditLogError extends Error {
  constructor(action: string, cause: string) {
    super(
      `The "${action}" operation COMPLETED, but writing its audit-log entry failed: ${cause}. ` +
        'Do not retry the operation — verify platform_admin_audit_log is present and writable.',
    );
    this.name = 'AdminAuditLogError';
  }
}

function normalizeResourceId(id: string | number | null | undefined): string | null {
  if (id === null || id === undefined) return null;
  return String(id);
}

export async function logAdminAction(params: LogAdminActionParams): Promise<void> {
  const db = createAdminClient();

  const row = {
    admin_user_id: params.admin.id,
    // Denormalized so the trail stays readable after the account is gone.
    admin_email: params.admin.email || null,
    action: params.action,
    resource_type: params.resourceType,
    resource_id: normalizeResourceId(params.resourceId),
    community_id: params.communityId ?? null,
    old_values: params.oldValues ?? null,
    new_values: params.newValues ?? null,
    metadata: params.metadata ?? null,
  };

  let failure: string | null = null;
  try {
    const { error } = await db.from('platform_admin_audit_log').insert(row as never);
    // PostgREST RESOLVES with an { error } object rather than throwing, so a
    // bare `await` here would swallow every write failure silently.
    if (error) failure = error.message;
  } catch (caught) {
    failure = caught instanceof Error ? caught.message : String(caught);
  }

  if (!failure) return;

  if (params.bestEffort) {
    // This event is then the only record of who did what, so it carries the
    // actor and the target. Ids only: no email, no values.
    Sentry.captureException(new AdminAuditLogError(params.action, failure), {
      level: 'warning',
      tags: { audit_action: params.action },
      extra: {
        admin_user_id: params.admin.id,
        resource_type: params.resourceType,
        resource_id: normalizeResourceId(params.resourceId),
        community_id: params.communityId ?? null,
      },
    });
    return;
  }

  Sentry.captureException(new AdminAuditLogError(params.action, failure), {
    tags: { audit_action: params.action },
  });
  throw new AdminAuditLogError(params.action, failure);
}
