-- Fail fast instead of queueing user, tip and payout writes behind a long transaction: the users
-- foreign key and the new columns on api_events and dev_test_events below take locks. A timeout fails
-- the deploy cleanly and it can be retried. LOCAL lasts until the migrator's transaction ends, so it
-- is put back at the end of this file for any later migration in the same run.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_status_code" integer,
	"last_error" text,
	"last_response" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_deliveries_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "webhook_deliveries_once" UNIQUE("endpoint_id","event_id"),
	CONSTRAINT "webhook_deliveries_status" CHECK ("webhook_deliveries"."status" IN ('pending', 'succeeded', 'failed')),
	CONSTRAINT "webhook_deliveries_mode" CHECK ("webhook_deliveries"."mode" IN ('test', 'live')),
	CONSTRAINT "webhook_deliveries_due" CHECK (("webhook_deliveries"."status" = 'pending') = ("webhook_deliveries"."next_attempt_at" IS NOT NULL)),
	CONSTRAINT "webhook_deliveries_response" CHECK ("webhook_deliveries"."last_response" IS NULL OR octet_length("webhook_deliveries"."last_response") <= 4096)
);
--> statement-breakpoint
CREATE TABLE "webhook_endpoints" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"url" text NOT NULL,
	"events" text[] DEFAULT '{"*"}' NOT NULL,
	"description" text,
	"secret_sealed" text,
	"previous_secret_sealed" text,
	"previous_secret_until" timestamp with time zone,
	"enabled" boolean DEFAULT true NOT NULL,
	"disabled_reason" text,
	"failing_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "webhook_endpoints_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "webhook_endpoints_mode" CHECK ("webhook_endpoints"."mode" IN ('test', 'live')),
	CONSTRAINT "webhook_endpoints_url" CHECK ("webhook_endpoints"."url" LIKE 'https://%' AND char_length("webhook_endpoints"."url") <= 2048),
	CONSTRAINT "webhook_endpoints_events" CHECK (cardinality("webhook_endpoints"."events") BETWEEN 1 AND 20),
	CONSTRAINT "webhook_endpoints_disabled" CHECK ("webhook_endpoints"."disabled_reason" IS NULL OR "webhook_endpoints"."disabled_reason" = 'failing'),
	CONSTRAINT "webhook_endpoints_secret" CHECK (("webhook_endpoints"."deleted_at" IS NULL) = ("webhook_endpoints"."secret_sealed" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "api_events" ADD COLUMN "fanned_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dev_test_events" ADD COLUMN "fanned_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoints"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhook_deliveries_due_at" ON "webhook_deliveries" USING btree ("next_attempt_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "webhook_deliveries_endpoint" ON "webhook_deliveries" USING btree ("endpoint_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "webhook_deliveries_created" ON "webhook_deliveries" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "webhook_endpoints_user" ON "webhook_endpoints" USING btree ("user_id","mode") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "api_events_to_fan_out" ON "api_events" USING btree ("created_at") WHERE fanned_out_at IS NULL;--> statement-breakpoint
CREATE INDEX "dev_test_events_to_fan_out" ON "dev_test_events" USING btree ("created_at") WHERE fanned_out_at IS NULL;--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts', 'checkouts_per_hour', 'failed_payments_per_hour', 'live_secret_keys', 'webhook_endpoints'));--> statement-breakpoint
-- Events recorded before webhooks existed had no endpoint to go to: mark them done, so none is sent.
-- Not batched: both tables are small (the developer API switches are off in production).
UPDATE "api_events" SET "fanned_out_at" = "created_at" WHERE "fanned_out_at" IS NULL;--> statement-breakpoint
UPDATE "dev_test_events" SET "fanned_out_at" = "created_at" WHERE "fanned_out_at" IS NULL;--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;