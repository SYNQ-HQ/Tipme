-- A finished account recovery switches off the account's live keys and webhooks (owner, 29 Dec 2026).
-- Only allows one more reason in each column: the release before this one runs on it unchanged.
ALTER TABLE "api_keys" DROP CONSTRAINT "api_keys_revoked_reason";--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DROP CONSTRAINT "webhook_endpoints_disabled";--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_revoked_reason" CHECK ("api_keys"."revoked_reason" IS NULL OR "api_keys"."revoked_reason" IN ('leaked', 'abuse', 'other', 'github', 'recovered'));--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_disabled" CHECK ("webhook_endpoints"."disabled_reason" IS NULL OR "webhook_endpoints"."disabled_reason" IN ('failing', 'recovered'));