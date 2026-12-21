-- Public API step 9 (app fees): an OAuth app's own fee on top of a tip. oauth_apps gains its fee
-- setting and a custom TipMe rate (with its agreement); oauth_grants the fee the person allowed;
-- api_checkouts the fee the app asked for; tip_quotes the priced fee, processing on it and who pays
-- it (payer_total = tip + app fee; TipMe's fee and the net stay priced on the tip). App earnings are a
-- fourth payable owner (oauth_app_id) on ledger_accounts, ledger_entries and payouts.
-- app_fee_cap_settings holds the cap and the processing payer: NO seed row (open money items until the
-- owner's margin check). Every existing row reads no fee. app_fee_sandbox_tests holds the record that the
-- sandbox test passed (approved default 9): none until staff record it, and the switch stays off till then.
-- collect_transfers gains oauth_app_id (owner 21 Dec 2026, "move app fees like tip shares"): an app's fee
-- on a tip moves to the app owner's receive-only account as its own share (`tipme-appfee-<tipId>`), and a
-- lost dispute takes it back with a `back` row (`tipme-appfee-back-<disputeId>`).
CREATE TABLE "app_fee_cap_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"cap_bps" integer NOT NULL,
	"processing_payer" text NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"set_by" uuid,
	"approved_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_fee_cap_settings_cap_bps" CHECK ("app_fee_cap_settings"."cap_bps" BETWEEN 1 AND 10000),
	CONSTRAINT "app_fee_cap_settings_payer" CHECK ("app_fee_cap_settings"."processing_payer" IN ('app', 'tipme')),
	CONSTRAINT "app_fee_cap_settings_reason" CHECK (char_length("app_fee_cap_settings"."reason") > 0)
);
--> statement-breakpoint
CREATE TABLE "app_fee_sandbox_tests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"note" text NOT NULL,
	"confirmed_by" uuid NOT NULL,
	"approved_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_fee_sandbox_tests_note" CHECK (char_length("app_fee_sandbox_tests"."note") BETWEEN 1 AND 500),
	CONSTRAINT "app_fee_sandbox_tests_reason" CHECK (char_length("app_fee_sandbox_tests"."reason") > 0)
);
--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_accounts_identity";--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_accounts_one_owner";--> statement-breakpoint
ALTER TABLE "payouts" DROP CONSTRAINT "payouts_owner";--> statement-breakpoint
ALTER TABLE "tip_quotes" DROP CONSTRAINT "tip_quotes_payer_total";--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD COLUMN "app_fee_kind" text;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD COLUMN "app_fee_bps" integer;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD COLUMN "app_fee_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD COLUMN "oauth_app_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "oauth_app_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD COLUMN "fee_kind" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD COLUMN "fee_bps" integer;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD COLUMN "fee_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD COLUMN "custom_fee_bps" integer;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD COLUMN "custom_fee_agreement" text;--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD COLUMN "allowed_fee_kind" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD COLUMN "allowed_fee_bps" integer;--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD COLUMN "allowed_fee_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "oauth_app_id" uuid;--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD COLUMN "app_fee_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD COLUMN "app_fee_processing_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD COLUMN "app_fee_processing_payer" text;--> statement-breakpoint
ALTER TABLE "app_fee_cap_settings" ADD CONSTRAINT "app_fee_cap_settings_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_fee_cap_settings" ADD CONSTRAINT "app_fee_cap_settings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_fee_cap_settings_effective_from" ON "app_fee_cap_settings" USING btree ("effective_from");--> statement-breakpoint
ALTER TABLE "app_fee_sandbox_tests" ADD CONSTRAINT "app_fee_sandbox_tests_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_fee_sandbox_tests" ADD CONSTRAINT "app_fee_sandbox_tests_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_oauth_app_id_oauth_apps_id_fk" FOREIGN KEY ("oauth_app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_oauth_app_id_oauth_apps_id_fk" FOREIGN KEY ("oauth_app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD CONSTRAINT "tip_quotes_app_id_oauth_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_entries_oauth_app" ON "ledger_entries" USING btree ("oauth_app_id") WHERE oauth_app_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payouts_oauth_app_created" ON "payouts" USING btree ("oauth_app_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE oauth_app_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_identity" UNIQUE NULLS NOT DISTINCT("code","currency","profile_id","business_id","organisation_id","oauth_app_id");--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_app_fee" CHECK (("api_checkouts"."app_fee_kind" IS NULL AND "api_checkouts"."app_fee_bps" IS NULL AND "api_checkouts"."app_fee_amount_minor" IS NULL) OR ("api_checkouts"."app_fee_kind" = 'percent' AND "api_checkouts"."app_fee_bps" IS NOT NULL AND "api_checkouts"."app_fee_bps" BETWEEN 1 AND 10000 AND "api_checkouts"."app_fee_amount_minor" IS NULL) OR ("api_checkouts"."app_fee_kind" = 'fixed' AND "api_checkouts"."app_fee_bps" IS NULL AND "api_checkouts"."app_fee_amount_minor" IS NOT NULL AND "api_checkouts"."app_fee_amount_minor" > 0));--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_app_fee_grant" CHECK ("api_checkouts"."app_fee_kind" IS NULL OR "api_checkouts"."grant_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_app_payable" CHECK ((code <> 'app_payable' OR oauth_app_id IS NOT NULL) AND (oauth_app_id IS NULL OR code IN ('app_payable', 'held_for_recipients')));--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_one_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id, oauth_app_id) <= 1);--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD CONSTRAINT "oauth_apps_fee" CHECK (("oauth_apps"."fee_kind" = 'none' AND "oauth_apps"."fee_bps" IS NULL AND "oauth_apps"."fee_amount_minor" IS NULL) OR ("oauth_apps"."fee_kind" = 'percent' AND "oauth_apps"."fee_bps" IS NOT NULL AND "oauth_apps"."fee_bps" BETWEEN 1 AND 10000 AND "oauth_apps"."fee_amount_minor" IS NULL) OR ("oauth_apps"."fee_kind" = 'fixed' AND "oauth_apps"."fee_bps" IS NULL AND "oauth_apps"."fee_amount_minor" IS NOT NULL AND "oauth_apps"."fee_amount_minor" > 0));--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD CONSTRAINT "oauth_apps_custom_fee" CHECK (("oauth_apps"."custom_fee_bps" IS NULL OR "oauth_apps"."custom_fee_bps" BETWEEN 200 AND 1000) AND ("oauth_apps"."custom_fee_bps" IS NULL) = ("oauth_apps"."custom_fee_agreement" IS NULL));--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD CONSTRAINT "oauth_grants_allowed_fee" CHECK (("oauth_grants"."allowed_fee_kind" = 'none' AND "oauth_grants"."allowed_fee_bps" IS NULL AND "oauth_grants"."allowed_fee_amount_minor" IS NULL) OR ("oauth_grants"."allowed_fee_kind" = 'percent' AND "oauth_grants"."allowed_fee_bps" IS NOT NULL AND "oauth_grants"."allowed_fee_bps" BETWEEN 1 AND 10000 AND "oauth_grants"."allowed_fee_amount_minor" IS NULL) OR ("oauth_grants"."allowed_fee_kind" = 'fixed' AND "oauth_grants"."allowed_fee_bps" IS NULL AND "oauth_grants"."allowed_fee_amount_minor" IS NOT NULL AND "oauth_grants"."allowed_fee_amount_minor" > 0));--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id, oauth_app_id) = 1);--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD CONSTRAINT "tip_quotes_app_fee" CHECK (app_fee_minor >= 0 AND app_fee_processing_minor BETWEEN 0 AND app_fee_minor AND (app_fee_minor = 0 OR (app_id IS NOT NULL AND collection_mode = 'collect' AND app_fee_processing_payer IS NOT NULL)));--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD CONSTRAINT "tip_quotes_app_fee_payer" CHECK (app_fee_processing_payer IS NULL OR app_fee_processing_payer IN ('app', 'tipme'));--> statement-breakpoint
ALTER TABLE "tip_quotes" ADD CONSTRAINT "tip_quotes_payer_total" CHECK (payer_total_minor = tip_minor + app_fee_minor);--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_key";--> statement-breakpoint
ALTER TABLE "collect_transfers" DROP CONSTRAINT "collect_transfers_owner";--> statement-breakpoint
DROP INDEX "collect_transfers_one_share";--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD COLUMN "oauth_app_id" uuid;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_oauth_app_id_oauth_apps_id_fk" FOREIGN KEY ("oauth_app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_transfers_one_app_share" ON "collect_transfers" USING btree ("tip_id") WHERE kind = 'share' AND oauth_app_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "collect_transfers_oauth_app" ON "collect_transfers" USING btree ("oauth_app_id","status") WHERE oauth_app_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_transfers_one_share" ON "collect_transfers" USING btree ("tip_id") WHERE kind = 'share' AND oauth_app_id IS NULL;--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_key" CHECK ((kind = 'share' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-' || tip_id::text)
        OR (kind = 'back' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-back-' || coalesce(refund_id, dispute_id)::text)
        OR (kind = 'return' AND tip_id IS NOT NULL AND idempotency_key = 'tipme-collect-return-' || refund_id::text)
        OR (kind = 'share' AND gift_id IS NOT NULL AND idempotency_key = 'tipme-gift-transfer-' || gift_id::text)
        OR (kind = 'share' AND oauth_app_id IS NOT NULL AND idempotency_key = 'tipme-appfee-' || tip_id::text)
        OR (kind = 'back' AND oauth_app_id IS NOT NULL AND dispute_id IS NOT NULL AND idempotency_key = 'tipme-appfee-back-' || dispute_id::text));--> statement-breakpoint
ALTER TABLE "collect_transfers" ADD CONSTRAINT "collect_transfers_owner" CHECK ((tip_id IS NOT NULL AND profile_id IS NOT NULL AND gift_id IS NULL AND organisation_id IS NULL AND oauth_app_id IS NULL)
        OR (kind = 'share' AND gift_id IS NOT NULL AND organisation_id IS NOT NULL AND tip_id IS NULL AND profile_id IS NULL AND business_id IS NULL AND oauth_app_id IS NULL)
        OR (kind IN ('share', 'back') AND oauth_app_id IS NOT NULL AND tip_id IS NOT NULL AND profile_id IS NULL AND business_id IS NULL AND gift_id IS NULL AND organisation_id IS NULL AND refund_id IS NULL));
--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD COLUMN "app_fee_minor" bigint;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_app_fee" CHECK ("dev_test_checkouts"."app_fee_minor" IS NULL OR "dev_test_checkouts"."app_fee_minor" > 0);--> statement-breakpoint
-- An entry's app is its account's, as a business's (tipme_entry_business, 0082) and an organisation's
-- (tipme_entry_organisation, 0152) are. Hand-written below the generated part.
CREATE FUNCTION tipme_entry_oauth_app() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.oauth_app_id IS DISTINCT FROM (SELECT oauth_app_id FROM ledger_accounts WHERE id = NEW.account_id) THEN
    RAISE EXCEPTION 'ledger entry app does not match its account'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_entries_oauth_app_account';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_oauth_app BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION tipme_entry_oauth_app();
