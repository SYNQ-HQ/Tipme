CREATE TABLE "giving_route_switches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"from_route" text NOT NULL,
	"to_route" text NOT NULL,
	"reason" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"approved_by" uuid,
	"approval_request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_route_switches_routes" CHECK (from_route IN ('direct', 'collect') AND to_route IN ('direct', 'collect') AND from_route <> to_route),
	CONSTRAINT "giving_route_switches_reason" CHECK (char_length(reason) > 0)
);
--> statement-breakpoint
ALTER TABLE "giving_audit_events" DROP CONSTRAINT "giving_audit_events_action";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "giving_settings" ADD COLUMN "default_route" text DEFAULT 'collect' NOT NULL;--> statement-breakpoint
ALTER TABLE "giving_route_switches" ADD CONSTRAINT "giving_route_switches_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_route_switches" ADD CONSTRAINT "giving_route_switches_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_route_switches" ADD CONSTRAINT "giving_route_switches_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_route_switches" ADD CONSTRAINT "giving_route_switches_approval_request_id_approval_requests_id_fk" FOREIGN KEY ("approval_request_id") REFERENCES "public"."approval_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "giving_route_switches_organisation" ON "giving_route_switches" USING btree ("organisation_id","created_at");--> statement-breakpoint
ALTER TABLE "giving_audit_events" ADD CONSTRAINT "giving_audit_events_action" CHECK (action IN ('category.add', 'category.change', 'category.archive', 'category.delete', 'branch.add', 'branch.change', 'branch.close', 'branches.on', 'branches.off', 'admin.invite', 'admin.join', 'admin.remove', 'profile.change', 'verification.submit', 'verification.decided', 'plan.change', 'export.csv', 'export.report', 'look.change', 'settings.change', 'route.switched', 'direct_account.started'));--> statement-breakpoint
ALTER TABLE "giving_settings" ADD CONSTRAINT "giving_settings_default_route" CHECK (default_route IN ('direct', 'collect'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK (kind IN ('tip', 'weekly_report', 'moment', 'collect_reminder', 'collect_verified', 'collect_name_recheck', 'collect_bank_review', 'collect_bank_approved', 'collect_bank_refused', 'dispute_hold', 'fee_waiver_started', 'fee_waiver_ended', 'giving_verified', 'giving_more_needed', 'giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed', 'payout_bank_rejected', 'business_invitation', 'business_verified', 'business_share_held_back', 'referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_qualified'));--> statement-breakpoint
CREATE TRIGGER giving_route_switches_append_only BEFORE UPDATE OR DELETE ON giving_route_switches
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER giving_route_switches_no_truncate BEFORE TRUNCATE ON giving_route_switches
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
