/**
 * Communities table — the core tenant entity.
 * Every tenant-scoped table references communities.id.
 */
import { sql } from 'drizzle-orm';
import { bigint, bigserial, boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { communityTypeEnum } from './enums';
import { billingGroups } from './billing-groups';

export const communities = pgTable('communities', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  /**
   * Optional short form of `name`, for headlines where the full legal name is
   * too long. NULL = not set, and readers fall back to `name`. At most 60
   * characters (DB CHECK below).
   */
  shortName: text('short_name'),
  slug: text('slug').notNull().unique(),
  communityType: communityTypeEnum('community_type').notNull(),
  /** AGENTS #19: Florida spans Eastern + Central. Timezone is per-community. */
  timezone: text('timezone').notNull().default('America/New_York'),
  addressLine1: text('address_line1'),
  addressLine2: text('address_line2'),
  city: text('city'),
  state: text('state'),
  zipCode: text('zip_code'),
  /**
   * The association office's hours as free text (for example "Mon-Fri, 9-5").
   * NULL = not set. At most 200 characters (DB CHECK below).
   */
  officeHours: text('office_hours'),
  /**
   * Units (condo) or parcels (HOA) — what decides whether Florida's website
   * rules apply at all: §718.111(12)(g) covers condos of 25+ units, §720.303
   * HOAs of 100+ parcels (`requirementLevel` in packages/shared site-diff).
   *
   * NULLABLE on purpose, and NULL means UNKNOWN, never zero. Signup and
   * "Add community" always collected this number and dropped it before the
   * insert, so every community created before migration 0081 has none unless
   * the backfill could recover it from its pending signup. Unknown is treated
   * as covered (the safe direction: a false "Required" is a nuisance, a false
   * "not required" is a legal exposure) and the editor asks the PM for it.
   */
  unitCount: integer('unit_count'),
  /** P2-38: Community logo — Supabase Storage path (stored via onboarding wizard). */
  logoPath: text('logo_path'),
  /** P3-47: White-label branding settings. Shape: { primaryColor?, secondaryColor?, logoPath? }.
   *  branding->>'logoPath' supersedes logo_path when present (migration window compatibility). */
  branding: jsonb('branding'),
  /** P4-55f: Per-community write-restriction settings for configurable-write tables.
   *  Absent key or 'all_members' = open writes (default, backward-compatible).
   *  'admin_only' = only the admin tier (property_manager, root_manager) may
   *  INSERT/UPDATE/DELETE. Board designation is NOT admin-tier (ADR-006).
   *  Enforced at RLS level via pp_rls_community_allows_member_writes(). */
  communitySettings: jsonb('community_settings')
    .$type<{
      announcementsWriteLevel?: 'all_members' | 'admin_only';
      meetingsWriteLevel?: 'all_members' | 'admin_only';
      meetingDocumentsWriteLevel?: 'all_members' | 'admin_only';
      unitsWriteLevel?: 'all_members' | 'admin_only';
      leasesWriteLevel?: 'all_members' | 'admin_only';
      documentCategoriesWriteLevel?: 'all_members' | 'admin_only';
      paymentFeePolicy?: 'owner_pays' | 'association_absorbs';
      /** Directory: a unit is "past due" when overdue > pastDueMinCents AND oldest charge > pastDueMinDays. */
      pastDueMinCents?: number;
      pastDueMinDays?: number;
      allowResidentVisitorRevoke?: boolean;
      /**
       * Condo/HOA only: let TENANTS read the "Inspection Reports" document
       * category (milestone inspections, SIRS). Absent / anything but `true`
       * = tenants cannot read it (owners and managers always can). Default
       * OFF because §718.111(12)(g) protects that records section for "unit
       * owners and association employees". Read strictly into
       * `CommunityMembership.tenantsCanViewInspectionReports`; enforced by
       * `@propertypro/shared` access-policies via `DocumentAccessContext`.
       */
      tenantsCanViewInspectionReports?: boolean;
      /**
       * Leases v3: expiry alert windows in days, ascending (e.g. [30, 60, 90]).
       * Absent = [30, 60, 90]. Edited by the root manager from the Leases page.
       */
      leaseAlertWindows?: number[];
      /**
       * Leases v3 (E11): allow a lease to name residents who have no email and
       * no login (household members in `unit_occupants`; notices go by mail or hand).
       * Read with a strict `=== true`, so absent means off — a community keeps
       * today's "every resident is a user" behaviour until someone opts in.
       * The client has not decided yet; this is the switch that defers it.
       */
      leasesAllowResidentsWithoutEmail?: boolean;
      // ── Legal gates ────────────────────────────────────────────────────────
      //
      // Per-community kill switches for features that carry statutory or
      // regulatory exposure. These are NOT plan entitlements and must never be
      // moved into `CommunityFeatures`: that path resolves through
      // `requirePlanFeature`, which FAILS OPEN when a community has no plan
      // (apps/web/src/lib/middleware/plan-guard.ts) — precisely the failure mode
      // these gates exist to prevent.
      //
      // Every key is a POSITIVE `…Enabled` boolean read with a strict `=== true`
      // comparison. A `…Disabled` name would make an absent key mean "enabled",
      // so a community row that predates the key would silently ship the feature
      // ON. Absent / null / false / the STRING "true" all mean disabled.
      //
      // Toggled by platform admins via apps/admin (audit-logged per key).
      // See docs/audits/2026-08-09-legal-risk-audit.md §2a.

      /**
       * §718.128 e-voting gate (legal-risk audit F-08).
       *
       * ⚠️ Turning this on has a DATABASE PRECONDITION. Migration
       * `0062_secret_ballot` is merged but deliberately unapplied in production
       * (docs/DEPLOYMENT.md §7.3), and the live ballot code already depends on
       * it: `castBallot` writes `election_ballot_submissions.selection_digest`,
       * which production lacks, and inserts `election_ballots` rows without
       * `submission_id` / `unit_id` / `voter_hash`, which are still NOT NULL
       * there. Setting this flag before applying 0062 makes the first ballot
       * cast fail with 42703 / 23502 — the gate hides a broken write path, it
       * does not protect one.
       */
      electionsAttorneyReviewed?: boolean;
      /** §718.303(3)/§720.305(2): no fine cap or fining-committee record yet (F-04). */
      violationFinesEnabled?: boolean;
      /** Off until the Connect flow is proven. Also starts automatic late fees (F-15). */
      assessmentPaymentsEnabled?: boolean;
      /** No inbound STOP handler, so TCPA consent revocation is unrecorded (F-10). */
      smsDispatchEnabled?: boolean;
      /** Generated notices state legal conclusions and name the wrong body (F-05). */
      noticePdfGenerationEnabled?: boolean;

      // ── Fine caps (F-04) ───────────────────────────────────────────────────
      //
      // NOT `…Enabled` booleans — these are numeric OVERRIDES, and their
      // absence means "use the statutory default", not "unlimited". The
      // defaults live in `packages/shared/src/compliance/fine-caps.ts` and are
      // what applies when these are unset, so a community row that predates
      // these keys is capped, not uncapped.
      //
      // An override exists because §718.303(3) and §720.305(2) set a floor that
      // an association's own governing documents may lower but, in some
      // readings, may also raise for particular categories. Setting one is a
      // deliberate, audit-logged platform-admin act — not something a board
      // can do to itself.
      /** Per-violation ceiling in cents. Absent = the statutory $100 default. */
      violationFineCapCents?: number;
      /** Aggregate-per-violation ceiling in cents. Absent = the $1,000 default. */
      violationFineAggregateCapCents?: number;
    }>()
    .notNull()
    .default({}),
  /** Billing group for PM volume discount consolidation. Null = community billed independently. */
  billingGroupId: bigint('billing_group_id', { mode: 'number' }).references(
    () => billingGroups.id,
    { onDelete: 'set null' },
  ),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  subscriptionPlan: text('subscription_plan'),
  subscriptionStatus: text('subscription_status'),
  /** P2-34a: When the most recent invoice.payment_failed event was received. Null = no active failure. */
  paymentFailedAt: timestamp('payment_failed_at', { withTimezone: true }),
  /** P2-34a: When the next payment reminder email should be sent. Null = no pending reminder. */
  nextReminderAt: timestamp('next_reminder_at', { withTimezone: true }),
  /** P2-34a: When the subscription was canceled (start of 30-day grace period). Null = not canceled. */
  subscriptionCanceledAt: timestamp('subscription_canceled_at', { withTimezone: true }),
  /** Stripe subscription current_period_end — trial end or renewal date for in-app banners. */
  subscriptionCurrentPeriodEndAt: timestamp('subscription_current_period_end_at', { withTimezone: true }),
  /** Account lifecycle: denormalized from access_plans for fast subscription guard check. */
  freeAccessExpiresAt: timestamp('free_access_expires_at', { withTimezone: true }),
  /** Admin: true for demo communities created via the admin console. */
  isDemo: boolean('is_demo').notNull().default(false),
  /** Admin: reserved for future auto-expiry. Demos persist until manually deleted. */
  demoExpiresAt: timestamp('demo_expires_at', { withTimezone: true }),
  /** Demo lifecycle: when full-feature trial access ends. Grace period = trial_ends_at → demo_expires_at. */
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  /** Phase 3: Optional custom domain for the community's public site. */
  customDomain: text('custom_domain'),
  /** Phase 2: lifecycle of the custom domain — null | 'pending' | 'active' | 'error'. */
  customDomainStatus: text('custom_domain_status'),
  /** Phase 2: when the custom domain first became active. */
  customDomainVerifiedAt: timestamp('custom_domain_verified_at', { withTimezone: true }),
  /** Phase 3: When the community's public site was last published. */
  sitePublishedAt: timestamp('site_published_at', { withTimezone: true }),
  /** Site onboarding wizard: when the PM finished the wizard (clicked Publish on
   *  the final step). Null = wizard never completed. Authoritative completion
   *  signal that supersedes the prior `branding.layoutId`-unset heuristic. */
  siteOnboardingCompletedAt: timestamp('site_onboarding_completed_at', { withTimezone: true }),
  /** Site onboarding wizard: resume state for a partially-completed wizard.
   *  `lastCompletedStep` is the 1-based index of the furthest step the PM
   *  finished, used to deep-link the "Resume customizing" banner. Null = no
   *  saved progress. */
  siteOnboardingProgress: jsonb('site_onboarding_progress').$type<{
    lastCompletedStep?: number;
  }>(),
  /**
   * The one-time "your website is live" email to owners, sent by the manager's
   * Email owners click (publishing never sends it). NULL = not sent. The send
   * claims this column with a conditional update (`WHERE site_live_notice_sent_at
   * IS NULL`), so a double click, or two managers at once, emails owners exactly
   * once; a send that fails releases the claim.
   */
  siteLiveNoticeSentAt: timestamp('site_live_notice_sent_at', { withTimezone: true }),
  /**
   * The manager chose not to email owners. NULL = not dismissed. The offer is
   * shown while both this and `siteLiveNoticeSentAt` are NULL.
   */
  siteLiveNoticeDismissedAt: timestamp('site_live_notice_dismissed_at', { withTimezone: true }),
  /** Mobile help: management contact info. */
  contactName: text('contact_name'),
  contactEmail: text('contact_email'),
  contactPhone: text('contact_phone'),
  /** Public compliance transparency page opt-in toggle. */
  transparencyEnabled: boolean('transparency_enabled').notNull().default(false),
  /** Timestamp when transparency scope disclosure was acknowledged by an authorized user. */
  transparencyAcknowledgedAt: timestamp('transparency_acknowledged_at', { withTimezone: true }),
  /** Snowbird digest board opt-in — when true, owners receive the periodic recap unless they opt out. */
  snowbirdDigestEnabled: boolean('snowbird_digest_enabled').notNull().default(false),
  /**
   * Website editor v3 Phase 7 — the urgent notice banner shown on every page of
   * the community's public site.
   *
   * Columns on `communities` rather than a table because the banner is a
   * per-community SINGLETON: exactly one is live at a time, and per-notice
   * history is already covered by `compliance_audit_log`. The public renderer
   * reads this row once per request anyway (`getCommunityPublicInfo`), so the
   * banner costs the statutory public entry point zero extra queries.
   *
   * This write BYPASSES the draft/publish layer — it is public the moment it
   * lands. The 240-character cap is therefore enforced three times: the Zod
   * request schema, the service, and a DB CHECK (see below).
   *
   * Null `urgentNoticeText` means no notice. Null `urgentNoticeExpiresAt` means
   * it stays up until a manager removes it. Expiry is compared at RENDER time,
   * never by a sweep, so a missed cron can never strand a live banner.
   */
  urgentNoticeText: text('urgent_notice_text'),
  urgentNoticeExpiresAt: timestamp('urgent_notice_expires_at', { withTimezone: true }),
  urgentNoticeSetAt: timestamp('urgent_notice_set_at', { withTimezone: true }),
  /**
   * Who posted it. No FK declared here: this references `auth.users`, a
   * different schema that drizzle cannot express. The constraint is added in
   * migration 0042 instead — same convention as `site_publish_snapshots
   * .actor_user_id` and `user_search_index`.
   */
  urgentNoticeSetBy: uuid('urgent_notice_set_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  // Hourly payment-alert-scheduler cron filters communities by next_reminder_at IS NOT NULL.
  // Partial index keeps the scan cheap regardless of total community count.
  index('communities_next_reminder_at_idx')
    .on(table.nextReminderAt)
    .where(sql`next_reminder_at IS NOT NULL`),
  // Partial unique index: one community per custom domain (among live rows).
  // Mirrors migration 0012 — declared here so drizzle-kit generate does not
  // emit a DROP INDEX on the next schema diff.
  uniqueIndex('communities_custom_domain_unique')
    .on(table.customDomain)
    .where(sql`custom_domain IS NOT NULL AND deleted_at IS NULL`),
  // The urgent notice is public the instant it is written — no draft, no
  // review. The 240-char cap is enforced at the Zod boundary and again in the
  // service; this is the backstop that survives a future caller skipping both.
  // Declared here so drizzle-kit generate does not emit a DROP CONSTRAINT on
  // the next schema diff. Mirrors migration 0042.
  check(
    'communities_urgent_notice_text_len',
    sql`${table.urgentNoticeText} IS NULL OR char_length(${table.urgentNoticeText}) <= 240`,
  ),
  // Same bounds as the write contracts (signup allows up to 20,000). The
  // backstop for a caller that skips them. Mirrors migration 0081.
  check(
    'communities_unit_count_range',
    sql`${table.unitCount} IS NULL OR (${table.unitCount} >= 1 AND ${table.unitCount} <= 100000)`,
  ),
  // Profile text bounds: the backstop for a caller that skips the request schema.
  // NULL means "not set" and passes a CHECK, so only a stored value is measured.
  // Mirrors migration 0095.
  check('communities_short_name_len', sql`char_length(${table.shortName}) <= 60`),
  check('communities_office_hours_len', sql`char_length(${table.officeHours}) <= 200`),
]);
