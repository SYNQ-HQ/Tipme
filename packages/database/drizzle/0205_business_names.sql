CREATE TABLE "business_name_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"business_id" uuid NOT NULL,
	"from_name" text NOT NULL,
	"to_name" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"asked_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refusal" text,
	"decided_at" timestamp with time zone,
	CONSTRAINT "business_name_changes_to_name" CHECK (char_length(to_name) BETWEEN 1 AND 80),
	CONSTRAINT "business_name_changes_status" CHECK (status IN ('waiting', 'approved', 'refused', 'cancelled')),
	CONSTRAINT "business_name_changes_decided" CHECK ((status = 'waiting') = (decided_at IS NULL)),
	CONSTRAINT "business_name_changes_refusal" CHECK ((status = 'refused') = (refusal IS NOT NULL) AND refusal IN ('other_business', 'not_yours', 'not_allowed'))
);
--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "business_name_changes" ADD CONSTRAINT "business_name_changes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_name_changes" ADD CONSTRAINT "business_name_changes_asked_by_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_name_changes_waiting" ON "business_name_changes" USING btree ("business_id") WHERE status = 'waiting';--> statement-breakpoint
CREATE INDEX "business_name_changes_business" ON "business_name_changes" USING btree ("business_id","created_at");--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'invite_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'business_bank_name', 'business_rename', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'developer_key_paused', 'developer_app_paused', 'dollars_waiting', 'dollar_rate_jump', 'giving_bank_name'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_page_paused', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'giving_withdrawal_paid', 'giving_withdrawal_failed', 'giving_bank_approved', 'giving_bank_refused', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'business_pro_ending', 'business_pro_renewal_failed', 'business_pro_ended', 'business_bank_approved', 'business_bank_refused', 'business_name_approved', 'business_name_refused', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_first_tip', 'referral_qualified', 'tip_invite_ready'));