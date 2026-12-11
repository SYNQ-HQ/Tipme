CREATE TABLE "giving_fee_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"free_bps" integer NOT NULL,
	"pro_bps" integer NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"staff_user_id" uuid,
	"approved_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_fee_rates_free_bps" CHECK ("giving_fee_rates"."free_bps" BETWEEN 150 AND 1000),
	CONSTRAINT "giving_fee_rates_pro_bps" CHECK ("giving_fee_rates"."pro_bps" BETWEEN 150 AND 1000),
	CONSTRAINT "giving_fee_rates_reason" CHECK (char_length("giving_fee_rates"."reason") > 0)
);
--> statement-breakpoint
CREATE TABLE "giving_limit_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"daily_limit_minor" bigint NOT NULL,
	"first_withdrawal_cap_minor" bigint NOT NULL,
	"allowance_minor" bigint NOT NULL,
	"delay_hours" integer NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"staff_user_id" uuid,
	"approved_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_limit_settings_daily" CHECK ("giving_limit_settings"."daily_limit_minor" BETWEEN 1000000 AND 5000000000),
	CONSTRAINT "giving_limit_settings_first_withdrawal_cap" CHECK ("giving_limit_settings"."first_withdrawal_cap_minor" > 0 AND "giving_limit_settings"."first_withdrawal_cap_minor" <= "giving_limit_settings"."daily_limit_minor"),
	CONSTRAINT "giving_limit_settings_allowance" CHECK ("giving_limit_settings"."allowance_minor" BETWEEN 0 AND 5000000000),
	CONSTRAINT "giving_limit_settings_delay" CHECK ("giving_limit_settings"."delay_hours" BETWEEN 0 AND 168),
	CONSTRAINT "giving_limit_settings_reason" CHECK (char_length("giving_limit_settings"."reason") > 0)
);
--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_key";--> statement-breakpoint
ALTER TABLE "giving_audit_events" DROP CONSTRAINT "giving_audit_events_action";--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "payout_destinations" DROP CONSTRAINT "payout_destinations_owner";--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ALTER COLUMN "profile_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "collect_transfers" ALTER COLUMN "tip_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "collect_transfers" ALTER COLUMN "profile_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD COLUMN "gift_id" uuid;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD COLUMN "last_suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD COLUMN "custom_fee_bps" integer;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "payment_account_id" uuid;--> statement-breakpoint
ALTER TABLE "giving_fee_rates" ADD CONSTRAINT "giving_fee_rates_staff_user_id_users_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_fee_rates" ADD CONSTRAINT "giving_fee_rates_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_limit_settings" ADD CONSTRAINT "giving_limit_settings_staff_user_id_users_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_limit_settings" ADD CONSTRAINT "giving_limit_settings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "giving_fee_rates_effective_from" ON "giving_fee_rates" USING btree ("effective_from");--> statement-breakpoint
CREATE INDEX "giving_limit_settings_effective_from" ON "giving_limit_settings" USING btree ("effective_from");--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ADD CONSTRAINT "collect_bank_name_reviews_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_gift_id_giving_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."giving_gifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_payment_account_id_payment_accounts_id_fk" FOREIGN KEY ("payment_account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_bank_name_reviews_organisation_open" ON "collect_bank_name_reviews" USING btree ("organisation_id") WHERE status = 'open' AND organisation_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_transfers_one_gift_share" ON "collect_transfers" USING btree ("gift_id") WHERE kind = 'share' AND gift_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "collect_transfers_organisation" ON "collect_transfers" USING btree ("organisation_id","status") WHERE organisation_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_destinations_organisation_account_active" ON "payout_destinations" USING btree ("payment_account_id") WHERE replaced_at IS NULL AND payment_account_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_destinations_organisation_accountless_active" ON "payout_destinations" USING btree ("organisation_id","provider") WHERE replaced_at IS NULL AND organisation_id IS NOT NULL AND payment_account_id IS NULL;--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ADD CONSTRAINT "collect_bank_name_reviews_owner" CHECK (num_nonnulls(profile_id, organisation_id) = 1);--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_owner" CHECK ((tip_id IS NOT NULL AND profile_id IS NOT NULL AND gift_id IS NULL AND organisation_id IS NULL)
        OR (kind = 'share' AND gift_id IS NOT NULL AND organisation_id IS NOT NULL AND tip_id IS NULL AND profile_id IS NULL AND business_id IS NULL));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_key" CHECK ((kind = 'share' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-' || tip_id::text)
        OR (kind = 'back' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-back-' || coalesce(refund_id, dispute_id)::text)
        OR (kind = 'return' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-return-' || refund_id::text)
        OR (kind = 'share' AND gift_id IS NOT NULL AND idempotency_key = 'tipme-gift-transfer-' || gift_id::text));--> statement-breakpoint
ALTER TABLE "giving_audit_events" ADD CONSTRAINT "giving_audit_events_action" CHECK (action IN ('category.add', 'category.change', 'category.archive', 'category.delete', 'branch.add', 'branch.change', 'branch.close', 'branches.on', 'branches.off', 'admin.invite', 'admin.join', 'admin.remove', 'profile.change', 'verification.submit', 'verification.decided', 'plan.change', 'export.csv', 'export.report', 'look.change', 'settings.change', 'route.switched', 'direct_account.started', 'giving.bank_saved', 'giving.bank_review_decided', 'giving.withdrawal_requested', 'giving.may_withdraw_changed'));--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD CONSTRAINT "giving_organisations_custom_fee" CHECK (custom_fee_bps IS NULL OR custom_fee_bps BETWEEN 150 AND 1000);--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'giving_bank_name'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'giving_withdrawal_paid', 'giving_withdrawal_failed', 'giving_bank_approved', 'giving_bank_refused', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_qualified'));--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_account_owner" CHECK (payment_account_id IS NULL OR organisation_id IS NOT NULL);--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id) = 1);--> statement-breakpoint
-- A suspension that has not been restored yet is the latest one.
UPDATE giving_organisations SET last_suspended_at = suspended_at WHERE suspended_at IS NOT NULL;
