-- Developer webhook endpoints (review of #545, owner 19 Dec 2026): the dashboard shows the signing
-- secret's last 4 characters and when an endpoint was turned off. Expand-only: two nullable columns
-- and a check that holds for null, so the previous release, still running during a blue/green
-- switch, keeps reading and writing the table as before (it names its columns and never these).
-- No backfill here: existing endpoints have no turned-off moment (nothing is shown), and their
-- secrets are sealed with an application key, so their last 4 is filled by the API the first time
-- it lists them (listWebhookEndpoints with the sealing key), and set on every create and roll.
-- The previous release rolls a secret without knowing secret_last4: the trigger below drops a last 4
-- that an update of the sealed secret leaves unchanged, so a stale one is never shown (the next
-- list fills it again). Likewise the previous release turns endpoints on and off (its owner's switch,
-- its worker after three days of failures) without knowing disabled_at: the second trigger sets the
-- moment when an update turns an endpoint off and leaves disabled_at as it was, and clears it when
-- one is turned on, so a stale "Turned off" time is never shown.
ALTER TABLE "webhook_endpoints" ADD COLUMN "secret_last4" text;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_secret_last4" CHECK ("webhook_endpoints"."secret_last4" IS NULL OR char_length("webhook_endpoints"."secret_last4") = 4);--> statement-breakpoint
CREATE FUNCTION tipme_webhook_last4_follows_secret() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.secret_sealed IS DISTINCT FROM OLD.secret_sealed
     AND NEW.secret_last4 IS NOT DISTINCT FROM OLD.secret_last4 THEN
    NEW.secret_last4 := NULL;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER webhook_endpoints_last4_follows_secret BEFORE UPDATE OF secret_sealed ON webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION tipme_webhook_last4_follows_secret();
--> statement-breakpoint
CREATE FUNCTION tipme_webhook_disabled_at_follows_enabled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.enabled AND NOT NEW.enabled
     AND NEW.disabled_at IS NOT DISTINCT FROM OLD.disabled_at THEN
    NEW.disabled_at := now();
  ELSIF NOT OLD.enabled AND NEW.enabled THEN
    NEW.disabled_at := NULL;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER webhook_endpoints_disabled_at_follows_enabled BEFORE UPDATE OF enabled ON webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION tipme_webhook_disabled_at_follows_enabled();
