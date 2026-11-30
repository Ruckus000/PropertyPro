-- One live PaymentIntent per charge (double-payment guard). Assessment line
-- items already carry payment_intent_id; rent obligations did not, so a second
-- rent payment could not be prevented. Expand-only: one nullable column, no
-- default, no backfill. Apply to production BEFORE the code that reads it.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "rent_obligations" ADD COLUMN "payment_intent_id" text;
