-- Post-migration privilege reconciliation for the local/CI test database.
--
-- Applied AFTER migrations, unlike local-supabase-stub.sql which runs before.
-- That ordering is the whole reason this file exists: the stub's
-- ALTER DEFAULT PRIVILEGES grants every table the migrations subsequently
-- create, so a revocation written in the stub is a no-op — the table does not
-- exist yet — and the grant lands afterwards regardless.
--
-- SINGLE SOURCE OF TRUTH, like the stub: applied by both the CI integration
-- jobs (.github/workflows/integration-tests.yml,
-- tenant-isolation-game-day.yml) and the local runner
-- (scripts/local-test-db.sh) so "green locally" == "green in CI".
--
-- Idempotent: safe to re-apply to an already-reconciled database.

-- ---------------------------------------------------------------------------
-- Tables production does NOT grant to anon/authenticated.
--
-- The blanket grant above mirrors Supabase's open baseline, but production is
-- not uniformly open: 11 of 99 public tables are unreachable by anon and
-- authenticated, protected by table ACL as well as RLS. Without replicating
-- that, the test database is MORE PERMISSIVE than production, and the suite's
-- "authenticated is denied on platform_admin_users" assertions fail — correctly,
-- because they describe production and the stub did not.
--
-- Derived by querying production (`has_table_privilege`) on 2026-07-26, not
-- guessed. Verified posture there: service_role can read all 99; anon and
-- authenticated can read 88.
--
-- All eleven are now reproducible from the migrations: 0005 revokes the three
-- site_* platform tables, and 0035 codifies the other eight, which until then
-- were live-database state with nothing in this repo that would recreate them.
--
-- So why does this file still exist, if the migrations now do the same thing?
-- Because the STUB runs before migrations and grants blanket privileges,
-- including on tables that already exist. On a persistent local database — where
-- re-running `local-test-db.sh setup` is the normal path — the migrations do NOT
-- re-run (the drizzle ledger records them as applied), so nothing re-narrows what
-- the stub just re-opened. This file is that backstop, and it is why a second
-- `setup` does not silently leave platform_admin_users readable by anon.
--
-- Guarded on existence so this is a no-op for tables a given migration state
-- has not created yet.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    -- Revoked by migration 0005.
    'site_theme_presets', 'site_starter_packs', 'site_layout_metadata',
    -- Revoked by migration 0035. Keep this list and that migration in sync.
    'access_plans', 'account_deletion_requests', 'conversion_events',
    'denied_visitors', 'platform_admin_users', 'public_site_templates',
    'revenue_snapshots', 'stripe_prices',
    -- Revoked by migration 0037, which also enabled RLS on it for the first
    -- time. Unlike the eleven above, this one was NOT already revoked in
    -- production — 0037 changes prod rather than codifying it.
    'user_search_index',
    -- Revoked by migration 0038, likewise a real change to prod rather than a
    -- codification: all three had RLS off, anon holding SELECT and authenticated
    -- holding SELECT/INSERT/UPDATE/DELETE. Keep this list and 0038 in sync.
    'users', 'pending_signups', 'stripe_webhook_events',
    -- Revoked by migration 0053. Its SEQUENCE needs revoking too — see the
    -- dedicated block below, because this loop only handles tables.
    'marketing_leads',
    -- Revoked by migration 0069. 0067 created the table and reasoned only about
    -- RLS, leaving the open grant baseline in place; 0069 closed it. Text
    -- primary key, so there is no sequence to chase.
    'cron_runs',
    -- Revoked by migration 0072, which creates them. Both have bigserial
    -- sequences, so the dedicated block below is required as well — the loop
    -- handles tables only. Added here the moment the first test asserted this
    -- posture: without it, `local-test-db.sh setup` on a persistent database
    -- re-applies the stub's blanket grant over tables the migrations do not
    -- re-create, and both tickets tables come back fully readable by anon while
    -- production has them revoked. That gap is not hypothetical — it is what
    -- this pair's own RLS suite failed on first run.
    'support_tickets', 'support_ticket_events',
    -- Revoked by migration 0068 the same way, and missing from this list until
    -- 0072 made the gap visible: on a PERSISTENT local database the stub's
    -- blanket grant is re-applied over them by `local-test-db.sh setup`, so the
    -- inbox — every message a correspondent has ever sent support@, privacy@ or
    -- contact@ — comes back readable by anon while production has it revoked.
    -- Same class as the tickets gap above; found by fixing that one.
    'support_inbox_threads', 'support_inbox_messages',
    -- Revoked by migration 0073, which creates them. Only the push table has a
    -- bigserial sequence — platform_admin_preferences is keyed on user_id, so
    -- there is nothing to chase for it in the sequence block below. Added here
    -- in the same change that created them, because the 0072/0068 pair proved
    -- what happens otherwise: on a PERSISTENT local database the stub's blanket
    -- grant is re-applied by `local-test-db.sh setup` over tables the migrations
    -- do not re-create, and these come back readable by anon while production
    -- has them revoked. Here that would expose which operator watches what and
    -- the endpoint+keys needed to push to their device.
    'platform_admin_preferences', 'platform_admin_push_subscriptions',
    -- Revoked by migration 0085, which creates it: household members' names,
    -- emails and phones. Sequence handled in the block below.
    'unit_occupants',
    -- Revoked by migration leases_v3_expand, which creates them: who is on
    -- each lease, §83.49 deposit records, renewal offers. Sequences below.
    'lease_residents', 'lease_deposits', 'lease_renewal_offers',
    -- Revoked by migration 0090, which creates it: owners' notice-consent
    -- records (email, IP, user agent). Sequence below.
    'notice_consent',
    -- Revoked by migration 0107, which creates it: who paid what twice.
    'surplus_payments'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t
      );
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- marketing_leads_id_seq (migration 0053) — the loop above handles TABLES only.
--
-- The stub's ALTER DEFAULT PRIVILEGES grants ALL ON SEQUENCES as well as tables,
-- so re-narrowing the table alone would leave anon and authenticated holding the
-- backing sequence: the table would look locked down while an INSERT path stayed
-- reachable. 0053 revokes both; so must this.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.sequences
     WHERE sequence_schema = 'public' AND sequence_name = 'marketing_leads_id_seq'
  ) THEN
    REVOKE ALL ON SEQUENCE public.marketing_leads_id_seq FROM anon, authenticated;
    GRANT USAGE, SELECT ON SEQUENCE public.marketing_leads_id_seq TO service_role;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- support_tickets_id_seq / support_ticket_events_id_seq (migration 0072) — the
-- loop above handles TABLES only, exactly as it does for marketing_leads.
--
-- Same consequence as there, and worth restating because it is the failure mode
-- that reads as success: re-narrowing the tables alone would leave anon and
-- authenticated holding the backing sequences, so both tables would look locked
-- down to a privilege check on the TABLE while an INSERT path stayed reachable.
-- 0072 revokes both; so must this.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  s text;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'support_tickets_id_seq', 'support_ticket_events_id_seq',
    -- 0068 revokes these two sequences alongside its tables; they were missing
    -- here for the same reason the tables were, and a readable sequence lets a
    -- caller enumerate how much correspondence exists even when the table is shut.
    'support_inbox_threads_id_seq', 'support_inbox_messages_id_seq',
    -- 0073's push table. Its sibling, platform_admin_preferences, is keyed on
    -- user_id and has NO sequence — the asymmetry is the schema's, not an
    -- omission here.
    'platform_admin_push_subscriptions_id_seq',
    -- 0085's household-members table.
    'unit_occupants_id_seq',
    -- leases_v3_expand's three tables.
    'lease_residents_id_seq', 'lease_deposits_id_seq', 'lease_renewal_offers_id_seq',
    -- 0090's notice-consent table.
    'notice_consent_id_seq',
    -- 0107's surplus-payments table.
    'surplus_payments_id_seq'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.sequences
       WHERE sequence_schema = 'public' AND sequence_name = s
    ) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', s);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO service_role', s);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- platform_admin_audit_log (migration 0052) — APPEND-ONLY, so it must NOT be
-- added to the loop above.
--
-- That loop grants service_role full SELECT/INSERT/UPDATE/DELETE. Applying it
-- to this table would hand back the UPDATE and DELETE privileges that 0052
-- deliberately withholds, silently destroying the append-only property on the
-- local/test database — i.e. the very property a test would be trying to
-- verify here. The grant below is intentionally narrower.
--
-- (The BEFORE UPDATE OR DELETE trigger from 0052 still fires regardless, but
-- the grant is the primary control and both should hold.)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'platform_admin_audit_log'
  ) THEN
    -- service_role must be REVOKED before the narrow GRANT: Supabase's default
    -- privileges hand it ALL at CREATE TABLE, and GRANT is additive. Without
    -- this the append-only property silently does not exist.
    REVOKE ALL ON TABLE public.platform_admin_audit_log FROM anon, authenticated, service_role;
    GRANT SELECT, INSERT ON TABLE public.platform_admin_audit_log TO service_role;

    REVOKE ALL ON SEQUENCE public.platform_admin_audit_log_id_seq FROM anon, authenticated, service_role;
    GRANT USAGE, SELECT ON SEQUENCE public.platform_admin_audit_log_id_seq TO service_role;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Tenant tables shut to the Data API by migration 0077.
--
-- A SEPARATE loop from the platform-table one above, on purpose: that loop
-- re-grants service_role full CRUD, and 0077 deliberately does not touch
-- service_role (several of these are append-only, and a blanket re-grant could
-- widen one). This block only revokes anon and authenticated, plus each table's
-- owned sequences, which is exactly what 0077 does.
--
-- Same reason as every entry above: on a PERSISTENT local database the stub's
-- blanket grant is re-applied by `local-test-db.sh setup` and the migrations do
-- not re-run, so without this every one of these tables (OAuth refresh tokens,
-- invite tokens, ballot submissions, leases) comes back member-readable locally
-- and in CI while production has it shut.
--
-- compliance_audit_log joined in migration 0105.
--
-- Keep in sync with 0077 (+ 0105) and DATA_API_REVOKED_TENANT_TABLES (rls-config.ts);
-- packages/db/__tests__/data-api-revoke-migration.test.ts enforces it.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  s text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'amenities', 'amenity_reservations', 'announcements', 'arc_submissions',
    'assessment_line_items', 'assessments',
    'community_join_requests', 'compliance_audit_log', 'compliance_checklist_items',
    'contract_bids',
    'contracts', 'document_categories', 'document_drafts', 'documents',
    'election_ballot_submissions', 'election_ballots', 'election_candidates',
    'election_eligibility_snapshots', 'election_proxies', 'elections',
    'emergency_broadcast_recipients', 'emergency_broadcasts',
    'esign_consent', 'esign_events', 'esign_signers', 'esign_submissions',
    'esign_templates', 'faqs', 'finance_stripe_webhook_events', 'forum_replies',
    'forum_threads', 'help_article_feedback', 'help_article_views',
    'insurance_policies', 'invitations', 'leases', 'ledger_entries',
    'maintenance_comments', 'meeting_documents', 'meetings', 'move_checklists',
    'package_log', 'polls', 'rent_obligations',
    'rent_payments', 'reserve_assets', 'stripe_connected_accounts',
    'support_access_log', 'support_consent_grants', 'units', 'vendors',
    'violation_fines', 'violations', 'visitor_log', 'wind_mitigation_reports',
    'work_orders'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);

      FOR s IN
        SELECT seq.relname
          FROM pg_depend d
          JOIN pg_class seq ON seq.oid = d.objid AND seq.relkind = 'S'
          JOIN pg_namespace n ON n.oid = seq.relnamespace
         WHERE d.refobjid = format('public.%I', t)::regclass
           AND d.deptype IN ('a', 'i')
           AND n.nspname = 'public'
      LOOP
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', s);
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Migration 0078: the Data API is READ-ONLY on every public table.
--
-- The stub runs before migrations and re-grants ALL on ALL TABLES (and resets
-- default privileges) on every `local-test-db.sh setup`; on a persistent
-- database the migrations do not re-run, so without this block every public
-- table comes back writable by authenticated locally and in CI while production
-- has none. The default-privilege revoke is repeated for the same reason: the
-- stub re-opens it, and a table a later migration creates on this database
-- would otherwise be born writable.
--
-- Keep in sync with 0078; data-api-revoke-writes-migration.test.ts enforces it.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
DO $$
BEGIN
  IF to_regprocedure('public.pp_sync_unit_rent_amount_from_lease(bigint)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.pp_sync_unit_rent_amount_from_lease(bigint)
      FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.pp_sync_unit_rent_amount_from_lease(bigint) TO service_role;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Migration 0079: communities is shut to the Data API.
--
-- The stub's blanket GRANT ALL ON ALL TABLES re-opens SELECT on communities on
-- every `local-test-db.sh setup`, which would silently expose stripe_customer_id
-- / stripe_subscription_id / cancellation notes again on a persistent local
-- database while production has no grant.
-- effective-role-revoke-communities-migration.test.ts checks this stays here.
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE public.communities FROM anon, authenticated;
