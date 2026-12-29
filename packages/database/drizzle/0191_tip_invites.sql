-- Invites to get a tip (owner, 28 Dec 2026): someone who isn't on TipMe is asked to make a page. A new table,
-- and one more kind for issues and for notifications. Only adds: the release before it runs on this unchanged.
CREATE TABLE "tip_invites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"supporter_user_id" uuid,
	"browser_hash" text,
	"supporter_name" text NOT NULL,
	"recipient_name" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"email_sealed" text,
	"joined_user_id" uuid,
	"joined_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_invites_code_unique" UNIQUE("code"),
	CONSTRAINT "tip_invites_status" CHECK (status IN ('waiting', 'ready', 'cancelled', 'reported')),
	CONSTRAINT "tip_invites_owner" CHECK ((supporter_user_id IS NULL) <> (browser_hash IS NULL)),
	CONSTRAINT "tip_invites_amount" CHECK (amount_minor > 0 AND currency = 'NGN'),
	CONSTRAINT "tip_invites_names" CHECK (char_length(supporter_name) BETWEEN 1 AND 60 AND char_length(recipient_name) BETWEEN 1 AND 60),
	CONSTRAINT "tip_invites_joined" CHECK ((joined_user_id IS NULL) = (joined_at IS NULL)),
	CONSTRAINT "tip_invites_ready" CHECK ((status = 'ready') = (ready_at IS NOT NULL) AND (status <> 'ready' OR joined_at IS NOT NULL)),
	CONSTRAINT "tip_invites_closed" CHECK ((status IN ('cancelled', 'reported')) = (closed_at IS NOT NULL)),
	CONSTRAINT "tip_invites_email" CHECK (email_sealed IS NULL OR status = 'waiting')
);
--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "tip_invites" ADD CONSTRAINT "tip_invites_supporter_user_id_users_id_fk" FOREIGN KEY ("supporter_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_invites" ADD CONSTRAINT "tip_invites_joined_user_id_users_id_fk" FOREIGN KEY ("joined_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tip_invites_supporter" ON "tip_invites" USING btree ("supporter_user_id","created_at") WHERE supporter_user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tip_invites_browser" ON "tip_invites" USING btree ("browser_hash","created_at") WHERE browser_hash IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tip_invites_joined_user" ON "tip_invites" USING btree ("joined_user_id") WHERE joined_user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tip_invites_ends" ON "tip_invites" USING btree ("ends_at");--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'invite_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'business_bank_name', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'developer_key_paused', 'developer_app_paused', 'giving_bank_name'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_page_paused', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'giving_withdrawal_paid', 'giving_withdrawal_failed', 'giving_bank_approved', 'giving_bank_refused', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'business_pro_ending', 'business_pro_renewal_failed', 'business_pro_ended', 'business_bank_approved', 'business_bank_refused', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_first_tip', 'referral_qualified', 'tip_invite_ready'));