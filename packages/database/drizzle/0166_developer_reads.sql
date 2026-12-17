-- Fail fast instead of queueing tip and payout writes behind a long transaction: the api_events
-- foreign keys below take locks on tips, payouts and api_checkouts. A timeout fails the deploy
-- cleanly and it can be retried. LOCAL lasts until the migrator's transaction ends, so it is put
-- back at the end of this file for any later migration in the same run.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
CREATE TABLE "api_payout_ids" (
	"payout_id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_payout_ids_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "api_tip_ids" (
	"tip_id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tip_ids_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "api_events" DROP CONSTRAINT "api_events_type";--> statement-breakpoint
ALTER TABLE "dev_test_events" DROP CONSTRAINT "dev_test_events_type";--> statement-breakpoint
ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "api_events" ALTER COLUMN "checkout_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_events" ADD COLUMN "tip_id" uuid;--> statement-breakpoint
ALTER TABLE "api_events" ADD COLUMN "payout_id" uuid;--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_subject" CHECK (num_nonnulls("api_events"."checkout_id", "api_events"."tip_id", "api_events"."payout_id") <= 1
        AND ("api_events"."type" NOT LIKE 'checkout.%' OR "api_events"."checkout_id" IS NOT NULL)
        AND ("api_events"."type" NOT LIKE 'tip.%' OR "api_events"."tip_id" IS NOT NULL)
        AND ("api_events"."type" NOT LIKE 'payout.%' OR "api_events"."payout_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_type" CHECK ("api_events"."type" IN ('checkout.expired', 'checkout.paid', 'tip.paid', 'tip.refunded', 'tip.reversed', 'payout.paid', 'payout.failed'));--> statement-breakpoint
ALTER TABLE "dev_test_events" ADD CONSTRAINT "dev_test_events_type" CHECK ("dev_test_events"."type" IN ('checkout.expired', 'checkout.paid', 'tip.paid'));--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts', 'checkouts_per_hour', 'failed_payments_per_hour', 'live_secret_keys'));--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;