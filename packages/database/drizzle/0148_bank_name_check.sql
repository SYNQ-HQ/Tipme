CREATE TABLE "collect_bank_name_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"destination_reference" text NOT NULL,
	"source" text NOT NULL,
	"outcome" text NOT NULL,
	"legal_name_digest" text NOT NULL,
	"bank_name_sealed" text,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collect_bank_name_reviews_source" CHECK (source IN ('add', 'backfill')),
	CONSTRAINT "collect_bank_name_reviews_outcome" CHECK (outcome IN ('partial', 'none', 'unavailable')),
	CONSTRAINT "collect_bank_name_reviews_digest" CHECK (legal_name_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "collect_bank_name_reviews_status" CHECK (status IN ('open', 'approved', 'refused', 'superseded')),
	CONSTRAINT "collect_bank_name_reviews_sealed_open_only" CHECK (status = 'open' OR bank_name_sealed IS NULL),
	CONSTRAINT "collect_bank_name_reviews_decided" CHECK ((status = 'open') = (decided_at IS NULL))
);
--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_known";--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" DROP CONSTRAINT "staff_permission_overrides_known";--> statement-breakpoint
ALTER TABLE "withdrawal_holds" DROP CONSTRAINT "withdrawal_holds_reason";--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "name_check" text;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "name_check_tries" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ADD CONSTRAINT "collect_bank_name_reviews_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_bank_name_reviews" ADD CONSTRAINT "collect_bank_name_reviews_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_bank_name_reviews_one_open" ON "collect_bank_name_reviews" USING btree ("profile_id") WHERE status = 'open';--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'business_invitation', 'business_verified', 'business_share_held_back'));--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_name_check" CHECK (name_check IS NULL OR name_check IN ('matched', 'review', 'approved'));--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_name_check_tries" CHECK (name_check_tries >= 0);--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review'));--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review'));--> statement-breakpoint
ALTER TABLE "withdrawal_holds" ADD CONSTRAINT "withdrawal_holds_reason" CHECK (reason IN ('reversal', 'in_debt', 'unexpected_payout', 'account_takeover', 'same_bank', 'bank_name'));
--> statement-breakpoint
-- ensureOwnerRole runs only when an owner is granted, so the existing owner gets the new permission
-- here (as 0146 did for referrals). Safe to run twice.
INSERT INTO role_permissions (role_id, permission)
SELECT id, 'bank_names.review' FROM roles WHERE id = 'owner'
ON CONFLICT DO NOTHING;
