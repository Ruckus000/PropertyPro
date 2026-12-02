-- esign_emailed_code: an optional code, emailed to each signer, before they can
-- read or sign a document.
--
-- WHY: an e-sign link is a whole credential and the sender used to hold every
-- signer's. With this on, a link alone is not enough: the person must also read
-- the mailbox the request was sent to. A manager turns it on per request, can
-- send a code again, and can let a named person through without one.
--
-- SAFETY: pure EXPAND. Every column is nullable or has a constant default, so no
-- table is rewritten and the code running today ignores them. Apply to
-- production BEFORE the code that reads them: the deploy's schema check refuses
-- a commit whose columns production lacks. No policy or grant changes: 0077
-- revoked both tables from anon and authenticated, so the hashes have no Data
-- API reader. The request table is altered before the signer table, the order the
-- app locks them in, so a signing in flight cannot deadlock with this.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "esign_submissions" ADD COLUMN "require_code" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_waived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_hash" text;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_sends" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "code_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "access_token_hash" text;--> statement-breakpoint
ALTER TABLE "esign_signers" ADD COLUMN "access_expires_at" timestamp with time zone;
