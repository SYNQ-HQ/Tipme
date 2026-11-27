-- TipMe Giving, Task 13: Giving Pro's price (no default row, O3), and an organisation as the
-- subject of a Pro purchase and its months, beside a page and a business. Exactly one owner each;
-- a business's or an organisation's purchase names who paid.
ALTER TABLE "pro_periods" DROP CONSTRAINT "pro_periods_owner";--> statement-breakpoint
ALTER TABLE "pro_prices" DROP CONSTRAINT "pro_prices_plan";--> statement-breakpoint
ALTER TABLE "pro_purchases" DROP CONSTRAINT "pro_purchases_owner";--> statement-breakpoint
ALTER TABLE "pro_purchases" DROP CONSTRAINT "pro_purchases_bought_by";--> statement-breakpoint
ALTER TABLE "pro_periods" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "pro_purchases" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "pro_periods" ADD CONSTRAINT "pro_periods_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_purchases" ADD CONSTRAINT "pro_purchases_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pro_periods_organisation_one_scheduled" ON "pro_periods" USING btree ("organisation_id") WHERE "pro_periods"."status" = 'SCHEDULED';--> statement-breakpoint
CREATE UNIQUE INDEX "pro_purchases_organisation_one_open" ON "pro_purchases" USING btree ("organisation_id") WHERE "pro_purchases"."status" IN ('PENDING', 'COLLECTING', 'UNKNOWN');--> statement-breakpoint
ALTER TABLE "pro_periods" ADD CONSTRAINT "pro_periods_organisation_start" UNIQUE("organisation_id","starts_at");--> statement-breakpoint
ALTER TABLE "pro_purchases" ADD CONSTRAINT "pro_purchases_organisation_idempotency" UNIQUE("organisation_id","idempotency_key");--> statement-breakpoint
ALTER TABLE "pro_periods" ADD CONSTRAINT "pro_periods_owner" CHECK (num_nonnulls("pro_periods"."profile_id", "pro_periods"."business_id", "pro_periods"."organisation_id") = 1);--> statement-breakpoint
ALTER TABLE "pro_prices" ADD CONSTRAINT "pro_prices_plan" CHECK ("pro_prices"."plan" IN ('personal', 'business', 'giving'));--> statement-breakpoint
ALTER TABLE "pro_purchases" ADD CONSTRAINT "pro_purchases_owner" CHECK (num_nonnulls("pro_purchases"."profile_id", "pro_purchases"."business_id", "pro_purchases"."organisation_id") = 1);--> statement-breakpoint
ALTER TABLE "pro_purchases" ADD CONSTRAINT "pro_purchases_bought_by" CHECK (("pro_purchases"."business_id" IS NULL AND "pro_purchases"."organisation_id" IS NULL) = ("pro_purchases"."bought_by" IS NULL));