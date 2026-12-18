ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "email_codes" DROP CONSTRAINT "email_codes_purpose";--> statement-breakpoint
-- The request log's index is swapped without CONCURRENTLY (review of #542, M11). That holds a lock
-- on api_request_log while the new index builds, which is fine while the developer switches are off
-- in production and the log is near empty; once live traffic writes to it, build such an index
-- CONCURRENTLY in its own migration instead.
DROP INDEX "api_request_log_user_at";--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "rolled_from" uuid;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_rolled_from_api_keys_id_fk" FOREIGN KEY ("rolled_from") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_rolled_from" ON "api_keys" USING btree ("rolled_from") WHERE rolled_from IS NOT NULL;--> statement-breakpoint
CREATE INDEX "api_request_log_user_mode_at" ON "api_request_log" USING btree ("user_id","mode","at" DESC NULLS LAST,"id" DESC NULLS LAST,"status");--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts', 'checkouts_per_hour', 'failed_payments_per_hour', 'live_secret_keys', 'live_publishable_keys', 'webhook_endpoints'));--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key'));