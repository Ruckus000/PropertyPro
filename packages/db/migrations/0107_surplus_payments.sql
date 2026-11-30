-- surplus_payments: payments that must be refunded, and the state of each refund.
--
-- WHY: a payment that arrives for a charge already paid (or cancelled) is posted
-- to the ledger. Refunding it can be refused, can wait days at the bank, and can
-- fail after Stripe said it succeeded, so it needs a state of its own.
--
-- SAFETY: pure EXPAND: a new table, nothing existing is altered. Apply to
-- production BEFORE the code that writes it.
-- ---------------------------------------------------------------------------
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "surplus_payments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"community_id" bigint NOT NULL,
	"unit_id" bigint NOT NULL,
	"payable_type" text NOT NULL,
	"payable_id" bigint NOT NULL,
	"payment_intent_id" text NOT NULL,
	"stripe_account_id" text,
	"payer_user_id" uuid,
	"amount_cents" bigint NOT NULL,
	"refunded_cents" bigint DEFAULT 0 NOT NULL,
	"stripe_fee_cents" bigint,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"auto_refund" boolean DEFAULT false NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"stripe_refund_id" text,
	"failure_reason" text,
	"requested_at" timestamp with time zone,
	"requested_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "surplus_payments_payable_type_check" CHECK ("surplus_payments"."payable_type" in ('assessment_line_item', 'rent_obligation')),
	CONSTRAINT "surplus_payments_reason_check" CHECK ("surplus_payments"."reason" in ('duplicate', 'charge_cancelled')),
	CONSTRAINT "surplus_payments_status_check" CHECK ("surplus_payments"."status" in ('open', 'pending', 'refunded', 'failed')),
	CONSTRAINT "surplus_payments_amount_check" CHECK ("surplus_payments"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "surplus_payments" ADD CONSTRAINT "surplus_payments_community_id_communities_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."communities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surplus_payments" ADD CONSTRAINT "surplus_payments_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surplus_payments" ADD CONSTRAINT "surplus_payments_payer_user_id_users_id_fk" FOREIGN KEY ("payer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surplus_payments" ADD CONSTRAINT "surplus_payments_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "surplus_payments_community_intent_uq" ON "surplus_payments" USING btree ("community_id","payment_intent_id");--> statement-breakpoint
CREATE INDEX "surplus_payments_unit_idx" ON "surplus_payments" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "surplus_payments_payable_idx" ON "surplus_payments" USING btree ("community_id","payable_type","payable_id");--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- RLS + grants, as 0085: a row names who paid what twice, so every policy is
-- manager-tier, and the Data API grants are revoked outright, sequence included.
-- The app writes as a privileged role and gates in the route.
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS "public"."surplus_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE IF EXISTS "public"."surplus_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE surplus_payments FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON SEQUENCE surplus_payments_id_seq FROM anon, authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE surplus_payments TO service_role;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE surplus_payments_id_seq TO service_role;--> statement-breakpoint
DROP TRIGGER IF EXISTS pp_rls_enforce_tenant_scope ON public."surplus_payments";--> statement-breakpoint
CREATE TRIGGER pp_rls_enforce_tenant_scope BEFORE INSERT OR UPDATE ON public.surplus_payments FOR EACH ROW EXECUTE FUNCTION pp_rls_enforce_tenant_community_id();--> statement-breakpoint
DROP POLICY IF EXISTS "pp_surplus_payments_select" ON public."surplus_payments";--> statement-breakpoint
CREATE POLICY "pp_surplus_payments_select" ON public."surplus_payments" AS PERMISSIVE FOR SELECT TO public
  USING (pp_rls_is_privileged() OR ((auth.uid() IS NOT NULL) AND pp_rls_can_access_community(community_id) AND pp_rls_can_read_audit_log(community_id)));--> statement-breakpoint
DROP POLICY IF EXISTS "pp_surplus_payments_insert" ON public."surplus_payments";--> statement-breakpoint
CREATE POLICY "pp_surplus_payments_insert" ON public."surplus_payments" AS PERMISSIVE FOR INSERT TO public
  WITH CHECK (pp_rls_is_privileged() OR ((auth.uid() IS NOT NULL) AND pp_rls_can_access_community(community_id) AND pp_rls_can_read_audit_log(community_id)));--> statement-breakpoint
DROP POLICY IF EXISTS "pp_surplus_payments_update" ON public."surplus_payments";--> statement-breakpoint
CREATE POLICY "pp_surplus_payments_update" ON public."surplus_payments" AS PERMISSIVE FOR UPDATE TO public
  USING (pp_rls_is_privileged() OR ((auth.uid() IS NOT NULL) AND pp_rls_can_access_community(community_id) AND pp_rls_can_read_audit_log(community_id)))
  WITH CHECK (pp_rls_is_privileged() OR ((auth.uid() IS NOT NULL) AND pp_rls_can_access_community(community_id) AND pp_rls_can_read_audit_log(community_id)));--> statement-breakpoint
DROP POLICY IF EXISTS "pp_surplus_payments_delete" ON public."surplus_payments";--> statement-breakpoint
CREATE POLICY "pp_surplus_payments_delete" ON public."surplus_payments" AS PERMISSIVE FOR DELETE TO public
  USING (pp_rls_is_privileged() OR ((auth.uid() IS NOT NULL) AND pp_rls_can_access_community(community_id) AND pp_rls_can_read_audit_log(community_id)));--> statement-breakpoint

COMMENT ON TABLE "surplus_payments" IS
  'Payments for a charge already paid or cancelled, and the state of each refund. Manager-only.';
