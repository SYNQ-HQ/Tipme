CREATE TABLE "api_idempotency_keys" (
	"user_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_idempotency_keys_user_id_mode_key_pk" PRIMARY KEY("user_id","mode","key"),
	CONSTRAINT "api_idempotency_keys_mode" CHECK ("api_idempotency_keys"."mode" IN ('test', 'live')),
	CONSTRAINT "api_idempotency_keys_key" CHECK (char_length("api_idempotency_keys"."key") BETWEEN 1 AND 255)
);
--> statement-breakpoint
CREATE TABLE "dev_test_checkouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"key_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"supporter_name" text,
	"message" text,
	"return_url" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dev_test_checkouts_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "dev_test_checkouts_status" CHECK ("dev_test_checkouts"."status" IN ('pending', 'paid', 'failed', 'expired')),
	CONSTRAINT "dev_test_checkouts_amount" CHECK ("dev_test_checkouts"."amount_minor" > 0),
	CONSTRAINT "dev_test_checkouts_currency" CHECK ("dev_test_checkouts"."currency" = 'NGN')
);
--> statement-breakpoint
CREATE TABLE "dev_test_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"object_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dev_test_events_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "dev_test_events_once" UNIQUE("type","object_id"),
	CONSTRAINT "dev_test_events_type" CHECK ("dev_test_events"."type" IN ('checkout.expired', 'tip.paid'))
);
--> statement-breakpoint
CREATE TABLE "dev_test_tips" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"checkout_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"tip_minor" bigint NOT NULL,
	"fee_minor" bigint NOT NULL,
	"net_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dev_test_tips_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "dev_test_tips_checkout_id_unique" UNIQUE("checkout_id"),
	CONSTRAINT "dev_test_tips_amounts" CHECK ("dev_test_tips"."tip_minor" > 0 AND "dev_test_tips"."fee_minor" >= 0 AND "dev_test_tips"."net_minor" = "dev_test_tips"."tip_minor" - "dev_test_tips"."fee_minor")
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "return_urls" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_tips" ADD CONSTRAINT "dev_test_tips_checkout_id_dev_test_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."dev_test_checkouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_idempotency_keys_created" ON "api_idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "dev_test_checkouts_user" ON "dev_test_checkouts" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "dev_test_checkouts_due" ON "dev_test_checkouts" USING btree ("expires_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "dev_test_checkouts_created" ON "dev_test_checkouts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "dev_test_events_user" ON "dev_test_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "dev_test_events_created" ON "dev_test_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "dev_test_tips_created" ON "dev_test_tips" USING btree ("created_at");