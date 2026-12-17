CREATE TABLE "api_checkouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"key_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"supporter_name" text,
	"message" text,
	"return_url" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"quote_id" uuid,
	"tip_public_id" text,
	"pay_started_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_checkouts_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "api_checkouts_quote_id_unique" UNIQUE("quote_id"),
	CONSTRAINT "api_checkouts_tip_public_id_unique" UNIQUE("tip_public_id"),
	CONSTRAINT "api_checkouts_status" CHECK ("api_checkouts"."status" IN ('pending', 'paying', 'expired')),
	CONSTRAINT "api_checkouts_claim" CHECK (("api_checkouts"."status" = 'paying') = ("api_checkouts"."quote_id" IS NOT NULL AND "api_checkouts"."tip_public_id" IS NOT NULL AND "api_checkouts"."pay_started_at" IS NOT NULL)),
	CONSTRAINT "api_checkouts_amount" CHECK ("api_checkouts"."amount_minor" > 0),
	CONSTRAINT "api_checkouts_currency" CHECK ("api_checkouts"."currency" = 'NGN')
);
--> statement-breakpoint
CREATE TABLE "api_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"checkout_id" uuid NOT NULL,
	"type" text NOT NULL,
	"object_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_events_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "api_events_once" UNIQUE("type","object_id"),
	CONSTRAINT "api_events_type" CHECK ("api_events"."type" IN ('checkout.expired'))
);
--> statement-breakpoint
ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "paused_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_quote_id_tip_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."tip_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_checkout_id_api_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."api_checkouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_checkouts_user" ON "api_checkouts" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "api_checkouts_due" ON "api_checkouts" USING btree ("expires_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "api_checkouts_key_open" ON "api_checkouts" USING btree ("key_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "api_checkouts_key_created" ON "api_checkouts" USING btree ("key_id","created_at");--> statement-breakpoint
CREATE INDEX "api_checkouts_key_paying" ON "api_checkouts" USING btree ("key_id","pay_started_at") WHERE status = 'paying';--> statement-breakpoint
CREATE INDEX "api_events_user" ON "api_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "api_events_created" ON "api_events" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts', 'checkouts_per_hour', 'failed_payments_per_hour'));--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'developer_key_paused', 'giving_bank_name'));