ALTER TABLE "email_codes" DROP CONSTRAINT "email_codes_purpose";--> statement-breakpoint
ALTER TABLE "fee_waivers" DROP CONSTRAINT "fee_waivers_account";--> statement-breakpoint
ALTER TABLE "payouts" DROP CONSTRAINT "payouts_owner";--> statement-breakpoint
ALTER TABLE "fee_waivers" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "giving_admins" ADD COLUMN "may_withdraw" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "fee_waivers" ADD CONSTRAINT "fee_waivers_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_waivers_organisation_key" ON "fee_waivers" USING btree ("organisation_id","fee","starts_at" DESC NULLS LAST) WHERE organisation_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payouts_organisation_created" ON "payouts" USING btree ("organisation_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE organisation_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal'));--> statement-breakpoint
ALTER TABLE "fee_waivers" ADD CONSTRAINT "fee_waivers_account" CHECK (("fee_waivers"."scope" = 'kind' AND "fee_waivers"."profile_id" IS NULL AND "fee_waivers"."business_id" IS NULL AND "fee_waivers"."organisation_id" IS NULL)
        OR ("fee_waivers"."scope" = 'account' AND "fee_waivers"."kind" = 'individual' AND "fee_waivers"."profile_id" IS NOT NULL AND "fee_waivers"."business_id" IS NULL AND "fee_waivers"."organisation_id" IS NULL)
        OR ("fee_waivers"."scope" = 'account' AND "fee_waivers"."kind" = 'business' AND "fee_waivers"."business_id" IS NOT NULL AND "fee_waivers"."profile_id" IS NULL AND "fee_waivers"."organisation_id" IS NULL)
        OR ("fee_waivers"."scope" = 'account' AND "fee_waivers"."kind" = 'giving' AND "fee_waivers"."fee" = 'withdrawal' AND "fee_waivers"."organisation_id" IS NOT NULL AND "fee_waivers"."profile_id" IS NULL AND "fee_waivers"."business_id" IS NULL));--> statement-breakpoint
ALTER TABLE "giving_admins" ADD CONSTRAINT "giving_admins_may_withdraw" CHECK (NOT may_withdraw OR role = 'hq_admin');--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id) = 1);