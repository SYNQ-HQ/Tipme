CREATE TABLE "store_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"subscription_id" uuid NOT NULL,
	"store" text NOT NULL,
	"reference" text NOT NULL,
	"price_milli" bigint,
	"currency" text,
	"paid_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_payments_reference" UNIQUE("store","reference"),
	CONSTRAINT "store_payments_store" CHECK ("store_payments"."store" IN ('apple', 'google')),
	CONSTRAINT "store_payments_price" CHECK ("store_payments"."price_milli" IS NULL OR "store_payments"."price_milli" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_subscriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"store" text NOT NULL,
	"reference" text NOT NULL,
	"product_id" text NOT NULL,
	"sandbox" boolean NOT NULL,
	"state" text NOT NULL,
	"renews" boolean NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"paid_until" timestamp with time zone NOT NULL,
	"covered_until" timestamp with time zone NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"next_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_subscriptions_reference" UNIQUE("store","reference"),
	CONSTRAINT "store_subscriptions_store" CHECK ("store_subscriptions"."store" IN ('apple', 'google')),
	CONSTRAINT "store_subscriptions_state" CHECK ("store_subscriptions"."state" IN ('ACTIVE', 'GRACE', 'RETRY', 'ENDED', 'REVOKED'))
);
--> statement-breakpoint
ALTER TABLE "store_payments" ADD CONSTRAINT "store_payments_subscription_id_store_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."store_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_subscriptions" ADD CONSTRAINT "store_subscriptions_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_payments_subscription" ON "store_payments" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "store_subscriptions_profile" ON "store_subscriptions" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "store_subscriptions_due" ON "store_subscriptions" USING btree ("next_read_at") WHERE "store_subscriptions"."next_read_at" IS NOT NULL;