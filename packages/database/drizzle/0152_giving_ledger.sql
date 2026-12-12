ALTER TYPE "public"."operation_type" ADD VALUE 'gift_payment';--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_accounts_identity";--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_accounts_one_owner";--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "gift_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_gift_id_giving_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."giving_gifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_transactions_gift" ON "ledger_transactions" USING btree ("gift_id");--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_identity" UNIQUE NULLS NOT DISTINCT("code","currency","profile_id","business_id","organisation_id");--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_organisation" CHECK ((code <> 'organisation_payable' OR organisation_id IS NOT NULL) AND (organisation_id IS NULL OR code IN ('organisation_payable', 'held_for_recipients')));--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_one_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id) <= 1);--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_gift" CHECK (operation_type::text <> 'gift_payment' OR (gift_id IS NOT NULL AND tip_id IS NULL));
--> statement-breakpoint
-- Giving phase 2, slice 1 (plan Task 5): an entry's organisation is its account's, as a business's
-- is (tipme_entry_business, 0082) and a person's is (0005). Hand-written below the generated part.
CREATE FUNCTION tipme_entry_organisation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organisation_id IS DISTINCT FROM (SELECT organisation_id FROM ledger_accounts WHERE id = NEW.account_id) THEN
    RAISE EXCEPTION 'ledger entry organisation does not match its account'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_entries_organisation_account';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_organisation BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION tipme_entry_organisation();
