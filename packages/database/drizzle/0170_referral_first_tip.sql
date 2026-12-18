ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD COLUMN "first_tip_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_page_paused', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'giving_withdrawal_paid', 'giving_withdrawal_failed', 'giving_bank_approved', 'giving_bank_refused', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_first_tip', 'referral_qualified'));--> statement-breakpoint
-- First tip (owner, 18 Dec 2026): every referral that already has a tip counting under the
-- qualifying rule (referral-stages.ts: SUCCEEDED, NGN, inside the window from sign-up, no refund
-- that isn't FAILED and no dispute; a business's tips only from when the person joined it as an
-- owner) gets that tip's completed_at. A qualified referral always has one: the qualified time when
-- no tip counts now (refunded since), never later than it. Nobody is told: the backfill writes no
-- notice. Excluded referrals are left alone.
UPDATE "referral_attributions" SET "first_tip_at" = found.at
  FROM (
    SELECT a.id, LEAST(
      (SELECT min(t.completed_at) FROM (
          SELECT t.id, t.completed_at FROM tips t
           WHERE t.profile_id IN (SELECT p.id FROM profiles p WHERE p.user_id = a.user_id)
          UNION
          SELECT t.id, t.completed_at FROM tips t
            JOIN business_locations l ON l.id = t.business_location_id
            JOIN business_managers m ON m.business_id = l.business_id
           WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL
             AND t.completed_at >= m.created_at
          UNION
          SELECT t.id, t.completed_at FROM tips t
            JOIN business_locations l ON l.id = t.team_location_id
            JOIN business_managers m ON m.business_id = l.business_id
           WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL
             AND t.completed_at >= m.created_at
        ) owned
        JOIN tips t ON t.id = owned.id
       WHERE t.status = 'SUCCEEDED' AND t.currency = 'NGN'
         AND t.completed_at >= a.created_at
         AND t.completed_at <= a.created_at + make_interval(days => COALESCE(
               (SELECT s.window_days FROM referral_settings s WHERE s.id = 1), 90))
         AND t.completed_at <= now()
         AND NOT EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = t.id AND r.status <> 'FAILED')
         AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.tip_id = t.id)),
      a.qualified_at) AS at
      FROM "referral_attributions" a
     WHERE a.first_tip_at IS NULL AND a.excluded_at IS NULL
  ) found
 WHERE "referral_attributions"."id" = found.id AND found.at IS NOT NULL;
