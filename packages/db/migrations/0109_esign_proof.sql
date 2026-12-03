-- esign_proof: the e-sign history can only grow, and each consent names the
-- wording it agreed to.
--
-- WHY: esign_events is the record of who opened, consented, signed or declined,
-- from where, and the signed PDF's certificate page is drawn from it. A row that
-- can be edited or removed proves nothing, so the database refuses UPDATE,
-- DELETE and TRUNCATE on it, as it already does for compliance_audit_log.
--
-- The one exception is a demo community (`communities.is_demo`). The nightly
-- demo reset (scripts/reset-demo.ts) and the demo seed delete demo requests and
-- their history, and both run against production. A real association's history
-- stays locked; a cascade from deleting its request or the association is
-- refused too, and the app never hard-deletes either. Deleting a demo community
-- row itself is refused as well (the cascade runs after the row is gone); the
-- reset keeps communities. Test teardown and scripts/reap-test-communities.ts
-- do not disable this trigger: inside their transaction they mark the
-- communities they delete as demo and delete those communities' requests first,
-- then the communities. That takes no table lock, so it cannot deadlock with
-- e-sign writes running beside it.
--
-- An UPDATE may not move a demo row into another community's history.
--
-- SAFETY: pure EXPAND. The new column is nullable, so no table is rewritten.
-- No code running today updates or deletes esign_events (grep: only
-- scripts/reset-demo.ts and scripts/seed-demo.ts, both demo-only), so the
-- trigger changes nothing for live traffic. No policy or grant changes: 0077
-- revoked these tables from anon and authenticated.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "esign_consent" ADD COLUMN "consent_version" text;--> statement-breakpoint

-- SECURITY INVOKER (the default): it reads one row of communities and raises.
CREATE OR REPLACE FUNCTION "public"."pp_esign_events_append_only"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- OLD does not exist for TRUNCATE, so it is never read there.
  IF TG_OP <> 'TRUNCATE' THEN
    -- An update may not carry a demo row into another community's history.
    IF EXISTS (SELECT 1 FROM public.communities c WHERE c.id = OLD.community_id AND c.is_demo)
       AND (TG_OP = 'DELETE' OR NEW.community_id = OLD.community_id) THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'esign_events is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "esign_events_append_only_guard" ON "public"."esign_events";--> statement-breakpoint
CREATE TRIGGER "esign_events_append_only_guard"
  BEFORE UPDATE OR DELETE ON "public"."esign_events"
  FOR EACH ROW EXECUTE FUNCTION "public"."pp_esign_events_append_only"();--> statement-breakpoint

-- A row trigger never fires for TRUNCATE, so it needs its own.
DROP TRIGGER IF EXISTS "esign_events_no_truncate" ON "public"."esign_events";--> statement-breakpoint
CREATE TRIGGER "esign_events_no_truncate"
  BEFORE TRUNCATE ON "public"."esign_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "public"."pp_esign_events_append_only"();
