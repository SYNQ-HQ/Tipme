ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "collect_waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_page_paused', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'giving_withdrawal_paid', 'giving_withdrawal_failed', 'giving_bank_approved', 'giving_bank_refused', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_qualified'));--> statement-breakpoint
-- S4 (owner, 18 Dec 2026): today's derived value, kept from now on. For every You collect recipient
-- not yet verified with a share TipMe still holds: when the oldest such tip settled (what
-- collectStatus derived until now, collect-guards.ts), so no page's pause day moves at deploy.
UPDATE "profiles" SET "collect_waiting_since" = w.first_at
  FROM (SELECT c.profile_id, min(t.completed_at) AS first_at
          FROM "collect_transfers" c JOIN "tips" t ON t.id = c.tip_id
         WHERE c.kind = 'share' AND c.profile_id IS NOT NULL
           AND c.status IN ('waiting', 'ready', 'sent', 'unknown', 'review')
         GROUP BY c.profile_id) w
 WHERE "profiles"."id" = w.profile_id
   AND "profiles"."collection_mode" = 'collect'
   AND "profiles"."collect_verified_at" IS NULL
   AND "profiles"."collect_waiting_since" IS NULL;
