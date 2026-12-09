-- Expand migration: what a meeting will consider that changes its notice rule.
--
-- A meeting that considers a special assessment, or an amendment to rules
-- about unit/parcel use, needs 14 days' notice even when it is a board meeting
-- (§718.112(2)(c)1, §720.303(2)(c)2). Nothing recorded either, so such a
-- meeting was scored and published as a 48-hour board meeting.
--
-- Default false keeps every existing meeting on its current rule. Constant
-- default + NOT NULL is a metadata-only ALTER on Postgres 11+: no table
-- rewrite, no backfill. Apply to production BEFORE the code that reads it ships.
ALTER TABLE "meetings" ADD COLUMN "considers_special_assessment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "considers_use_rule_change" boolean DEFAULT false NOT NULL;