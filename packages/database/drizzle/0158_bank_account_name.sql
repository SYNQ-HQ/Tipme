ALTER TABLE "payout_destinations" ADD COLUMN "account_name_sealed" text;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "account_name_tries" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_account_name_current" CHECK (replaced_at IS NULL OR account_name_sealed IS NULL);--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_account_name_person" CHECK (account_name_sealed IS NULL OR profile_id IS NOT NULL);--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_account_name_tries" CHECK (account_name_tries >= 0);