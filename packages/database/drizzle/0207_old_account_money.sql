ALTER TYPE "public"."operation_type" ADD VALUE 'collect_move';--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_kind";--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_back_source";--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_key";--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_owner";--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD COLUMN "moved_account_id" uuid;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD COLUMN "sweep_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD COLUMN "next_sweep_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_moved_account_id_payment_account_archive_id_fk" FOREIGN KEY ("moved_account_id") REFERENCES "public"."payment_account_archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_sweep_id_collect_transfers_id_fk" FOREIGN KEY ("sweep_id") REFERENCES "public"."collect_transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_transfers_one_open_sweep" ON "collect_transfers" USING btree ("moved_account_id") WHERE kind = 'sweep' AND status NOT IN ('paid', 'cancelled');--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_sweep" CHECK ((kind = 'moved') = (sweep_id IS NOT NULL));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_kind" CHECK (kind IN ('share', 'back', 'return', 'sweep', 'moved'));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_back_source" CHECK ((kind IN ('share', 'sweep', 'moved') AND refund_id IS NULL AND dispute_id IS NULL)
        OR (kind = 'back' AND (refund_id IS NULL) <> (dispute_id IS NULL))
        OR (kind = 'return' AND refund_id IS NOT NULL AND dispute_id IS NULL));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_key" CHECK ((kind = 'share' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-' || tip_id::text)
        OR (kind = 'back' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-back-' || coalesce(refund_id, dispute_id)::text)
        OR (kind = 'return' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-return-' || refund_id::text)
        OR (kind = 'share' AND gift_id IS NOT NULL AND idempotency_key = 'tipme-gift-transfer-' || gift_id::text)
        OR (kind = 'share' AND oauth_app_id IS NOT NULL AND idempotency_key = 'tipme-appfee-' || tip_id::text)
        OR (kind = 'back' AND oauth_app_id IS NOT NULL AND dispute_id IS NOT NULL AND idempotency_key = 'tipme-appfee-back-' || dispute_id::text)
        OR (kind = 'sweep' AND idempotency_key = 'tipme-collect-sweep-' || id::text)
        OR (kind = 'moved' AND sweep_id IS NOT NULL AND idempotency_key = 'tipme-collect-moved-' || sweep_id::text));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_owner" CHECK ((kind IN ('share', 'back', 'return') AND tip_id IS NOT NULL AND profile_id IS NOT NULL AND gift_id IS NULL AND organisation_id IS NULL AND oauth_app_id IS NULL AND moved_account_id IS NULL)
        OR (kind = 'share' AND gift_id IS NOT NULL AND organisation_id IS NOT NULL AND tip_id IS NULL AND profile_id IS NULL AND business_id IS NULL AND oauth_app_id IS NULL AND moved_account_id IS NULL)
        OR (kind IN ('share', 'back') AND oauth_app_id IS NOT NULL AND tip_id IS NOT NULL AND profile_id IS NULL AND business_id IS NULL AND gift_id IS NULL AND organisation_id IS NULL AND refund_id IS NULL AND moved_account_id IS NULL)
        OR (kind IN ('sweep', 'moved') AND moved_account_id IS NOT NULL AND profile_id IS NOT NULL AND tip_id IS NULL AND business_id IS NULL AND gift_id IS NULL AND organisation_id IS NULL AND oauth_app_id IS NULL));--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_on_old_account" CHECK (code <> 'on_old_account' OR (profile_id IS NOT NULL AND currency = 'NGN'));--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD CONSTRAINT "payment_account_archive_sweep" CHECK ("payment_account_archive"."next_sweep_at" IS NULL OR ("payment_account_archive"."move_id" IS NOT NULL AND "payment_account_archive"."provider_account_reference" IS NOT NULL));