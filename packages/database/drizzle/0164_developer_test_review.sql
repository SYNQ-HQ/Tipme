-- Review of #522. 0163 may already hold rows (staging), so this upgrades them in place.
-- 1. Idempotency entries become per API key. They only replay answers for 24 hours, so the table is
--    recreated empty rather than guessing which key wrote each old row.
DROP TABLE "api_idempotency_keys";--> statement-breakpoint
CREATE TABLE "api_idempotency_keys" (
	"key_id" uuid NOT NULL,
	"key" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_idempotency_keys_key_id_key_pk" PRIMARY KEY("key_id","key"),
	CONSTRAINT "api_idempotency_keys_key" CHECK (char_length("api_idempotency_keys"."key") BETWEEN 1 AND 255)
);--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_idempotency_keys_created" ON "api_idempotency_keys" USING btree ("created_at");--> statement-breakpoint
-- 2. Every test event names the checkout it is about: checkout.expired by the checkout's public id,
--    tip.paid through the tip's. user_id is reset from that checkout. An event whose checkout or tip
--    can't be found is deleted, then the column becomes required.
ALTER TABLE "dev_test_events" ADD COLUMN "checkout_id" uuid;--> statement-breakpoint
UPDATE "dev_test_events" e SET "checkout_id" = c."id", "user_id" = c."user_id"
FROM "dev_test_checkouts" c
WHERE e."type" = 'checkout.expired' AND c."public_id" = e."object_id";--> statement-breakpoint
UPDATE "dev_test_events" e SET "checkout_id" = c."id", "user_id" = c."user_id"
FROM "dev_test_tips" t JOIN "dev_test_checkouts" c ON c."id" = t."checkout_id"
WHERE e."type" = 'tip.paid' AND t."public_id" = e."object_id";--> statement-breakpoint
DELETE FROM "dev_test_events" WHERE "checkout_id" IS NULL;--> statement-breakpoint
ALTER TABLE "dev_test_events" ALTER COLUMN "checkout_id" SET NOT NULL;--> statement-breakpoint
-- A tip's owner and page are its checkout's (no link checked them before).
UPDATE "dev_test_tips" t SET "user_id" = c."user_id", "profile_id" = c."profile_id"
FROM "dev_test_checkouts" c
WHERE c."id" = t."checkout_id" AND (t."user_id" <> c."user_id" OR t."profile_id" <> c."profile_id");--> statement-breakpoint
-- 3. Every link out of the test tables cascades.
ALTER TABLE "dev_test_checkouts" DROP CONSTRAINT "dev_test_checkouts_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" DROP CONSTRAINT "dev_test_checkouts_key_id_api_keys_id_fk";--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" DROP CONSTRAINT "dev_test_checkouts_profile_id_profiles_id_fk";--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_events" ADD CONSTRAINT "dev_test_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_events" ADD CONSTRAINT "dev_test_events_checkout_id_dev_test_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."dev_test_checkouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_tips" ADD CONSTRAINT "dev_test_tips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_test_tips" ADD CONSTRAINT "dev_test_tips_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- 4. The open checkouts count per key, and its plan limit.
CREATE INDEX "dev_test_checkouts_key_open" ON "dev_test_checkouts" USING btree ("key_id") WHERE status = 'pending';--> statement-breakpoint
ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts'));
