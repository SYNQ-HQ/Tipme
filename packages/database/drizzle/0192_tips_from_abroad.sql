-- Tips from abroad (ADR-0018, PROPOSED), behind `dollar_tips` (off). A tip stays a naira tip; what the card is
-- charged in dollars is one row beside its quote. Only adds: the release before it runs on this unchanged, and
-- every existing row reads null in the new columns. dollar_tip_settings has NO seed row: with none, dollar tips
-- are closed. Hand-written triggers follow the generated part.
ALTER TYPE "public"."operation_type" ADD VALUE 'dollar_payment';--> statement-breakpoint
ALTER TYPE "public"."operation_type" ADD VALUE 'dollar_reversal';--> statement-breakpoint
ALTER TYPE "public"."operation_type" ADD VALUE 'currency_exchange';--> statement-breakpoint
CREATE TABLE "dollar_exchange_tips" (
	"tip_id" uuid PRIMARY KEY NOT NULL,
	"exchange_id" uuid NOT NULL,
	"dollars_minor" bigint NOT NULL,
	"promised_minor" bigint NOT NULL,
	"share_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dollar_exchange_tips_amounts" CHECK (dollars_minor > 0 AND share_minor >= 0 AND promised_minor >= share_minor)
);
--> statement-breakpoint
CREATE TABLE "dollar_exchanges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"environment" "provider_environment" NOT NULL,
	"reference" text NOT NULL,
	"dollars_minor" bigint NOT NULL,
	"naira_minor" bigint NOT NULL,
	"promised_minor" bigint NOT NULL,
	"exchanged_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dollar_exchanges_reference" UNIQUE("provider","reference"),
	CONSTRAINT "dollar_exchanges_provider" CHECK (provider ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "dollar_exchanges_reference_text" CHECK (char_length(reference) BETWEEN 1 AND 200),
	CONSTRAINT "dollar_exchanges_amounts" CHECK (dollars_minor > 0 AND naira_minor > 0 AND promised_minor >= 0)
);
--> statement-breakpoint
CREATE TABLE "dollar_rate_readings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"environment" "provider_environment" NOT NULL,
	"rate_minor" bigint NOT NULL,
	"used" boolean NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dollar_rate_readings_provider" CHECK (provider ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "dollar_rate_readings_rate" CHECK (rate_minor > 0)
);
--> statement-breakpoint
CREATE TABLE "dollar_tip_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"card_rate_bps" integer NOT NULL,
	"card_fixed_minor" bigint NOT NULL,
	"min_minor" bigint NOT NULL,
	"cushion_bps" integer NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"set_by" uuid,
	"approved_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dollar_tip_settings_card" CHECK (card_rate_bps BETWEEN 0 AND 3000 AND card_fixed_minor >= 0),
	CONSTRAINT "dollar_tip_settings_min" CHECK (min_minor > 0),
	CONSTRAINT "dollar_tip_settings_cushion" CHECK (cushion_bps BETWEEN 0 AND 500),
	CONSTRAINT "dollar_tip_settings_reason" CHECK (char_length(reason) > 0)
);
--> statement-breakpoint
CREATE TABLE "tip_dollar_charges" (
	"quote_id" uuid PRIMARY KEY NOT NULL,
	"currency" char(3) NOT NULL,
	"tip_minor" bigint NOT NULL,
	"card_fee_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"rate_minor" bigint NOT NULL,
	"setting_id" uuid NOT NULL,
	"reading_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_dollar_charges_currency" CHECK (currency = 'USD'),
	CONSTRAINT "tip_dollar_charges_amounts" CHECK (tip_minor > 0 AND card_fee_minor >= 0 AND rate_minor > 0),
	CONSTRAINT "tip_dollar_charges_total" CHECK (total_minor = tip_minor + card_fee_minor)
);
--> statement-breakpoint
CREATE TABLE "tip_dollar_payments" (
	"tip_id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"environment" "provider_environment" NOT NULL,
	"charge_reference" text,
	"fee_minor" bigint NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_dollar_payments_attempt_id_unique" UNIQUE("attempt_id"),
	CONSTRAINT "tip_dollar_payments_provider" CHECK (provider ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "tip_dollar_payments_fee" CHECK (fee_minor >= 0)
);
--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_held";--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "dollar_minor" bigint;--> statement-breakpoint
ALTER TABLE "tip_refunds" ADD COLUMN "dollar_minor" bigint;--> statement-breakpoint
ALTER TABLE "tip_refunds" ADD COLUMN "dollar_refunded_minor" bigint;--> statement-breakpoint
ALTER TABLE "tip_refunds" ADD COLUMN "dollar_fee_minor" bigint;--> statement-breakpoint
ALTER TABLE "dollar_exchange_tips" ADD CONSTRAINT "dollar_exchange_tips_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dollar_exchange_tips" ADD CONSTRAINT "dollar_exchange_tips_exchange_id_dollar_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."dollar_exchanges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dollar_tip_settings" ADD CONSTRAINT "dollar_tip_settings_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dollar_tip_settings" ADD CONSTRAINT "dollar_tip_settings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_dollar_charges" ADD CONSTRAINT "tip_dollar_charges_quote_id_tip_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."tip_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_dollar_charges" ADD CONSTRAINT "tip_dollar_charges_setting_id_dollar_tip_settings_id_fk" FOREIGN KEY ("setting_id") REFERENCES "public"."dollar_tip_settings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_dollar_charges" ADD CONSTRAINT "tip_dollar_charges_reading_id_dollar_rate_readings_id_fk" FOREIGN KEY ("reading_id") REFERENCES "public"."dollar_rate_readings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_dollar_payments" ADD CONSTRAINT "tip_dollar_payments_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_dollar_payments" ADD CONSTRAINT "tip_dollar_payments_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dollar_exchange_tips_exchange" ON "dollar_exchange_tips" USING btree ("exchange_id");--> statement-breakpoint
CREATE INDEX "dollar_rate_readings_latest" ON "dollar_rate_readings" USING btree ("provider","environment","read_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "dollar_tip_settings_effective_from" ON "dollar_tip_settings" USING btree ("effective_from");--> statement-breakpoint
CREATE INDEX "tip_dollar_payments_paid" ON "tip_dollar_payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "tip_dollar_payments_charge" ON "tip_dollar_payments" USING btree ("charge_reference") WHERE charge_reference IS NOT NULL;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_held" CHECK (held_minor >= 0 AND (currency <> 'NGN' OR held_minor <= amount_minor));--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_dollars" CHECK (dollar_minor IS NULL OR (dollar_minor > 0 AND currency = 'NGN'));--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'invite_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'business_bank_name', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'developer_key_paused', 'developer_app_paused', 'dollars_waiting', 'dollar_rate_jump', 'giving_bank_name'));--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_awaiting_exchange" CHECK (code <> 'awaiting_exchange' OR (profile_id IS NOT NULL AND currency = 'NGN'));--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_dollars" CHECK ((operation_type::text NOT IN ('dollar_payment', 'dollar_reversal') OR (currency = 'USD' AND tip_id IS NOT NULL))
        AND (operation_type::text <> 'currency_exchange' OR (currency IN ('USD', 'NGN') AND tip_id IS NULL)));--> statement-breakpoint
ALTER TABLE "tip_refunds" ADD CONSTRAINT "tip_refunds_dollars" CHECK (("tip_refunds"."dollar_minor" IS NULL AND "tip_refunds"."dollar_refunded_minor" IS NULL AND "tip_refunds"."dollar_fee_minor" IS NULL)
        OR ("tip_refunds"."dollar_minor" IS NOT NULL AND "tip_refunds"."dollar_minor" > 0 AND "tip_refunds"."currency" = 'NGN' AND "tip_refunds"."collect_plan" IS NOT NULL
          AND ("tip_refunds"."dollar_refunded_minor" IS NULL OR "tip_refunds"."dollar_refunded_minor" > 0)
          AND ("tip_refunds"."dollar_fee_minor" IS NULL OR "tip_refunds"."dollar_fee_minor" >= 0)));--> statement-breakpoint
-- History: never edited, deleted or truncated (tests opt in).
CREATE TRIGGER dollar_tip_settings_append_only BEFORE UPDATE OR DELETE ON dollar_tip_settings
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER dollar_tip_settings_no_truncate BEFORE TRUNCATE ON dollar_tip_settings
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER dollar_rate_readings_append_only BEFORE UPDATE OR DELETE ON dollar_rate_readings
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER dollar_rate_readings_no_truncate BEFORE TRUNCATE ON dollar_rate_readings
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER tip_dollar_charges_append_only BEFORE UPDATE OR DELETE ON tip_dollar_charges
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER tip_dollar_charges_no_truncate BEFORE TRUNCATE ON tip_dollar_charges
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER tip_dollar_payments_append_only BEFORE UPDATE OR DELETE ON tip_dollar_payments
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER tip_dollar_payments_no_truncate BEFORE TRUNCATE ON tip_dollar_payments
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER dollar_exchanges_append_only BEFORE UPDATE OR DELETE ON dollar_exchanges
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER dollar_exchanges_no_truncate BEFORE TRUNCATE ON dollar_exchanges
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_tips_append_only BEFORE UPDATE OR DELETE ON dollar_exchange_tips
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_tips_no_truncate BEFORE TRUNCATE ON dollar_exchange_tips
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
-- A dollar charge belongs to a plain collect tip in naira worth exactly the converted amount: whole naira,
-- rounded down, at the reading less the settings' cushion. A reading set aside as wild never prices one.
CREATE FUNCTION tipme_dollar_charge_matches_quote() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  quote tip_quotes%ROWTYPE;
  cushion integer;
  reading dollar_rate_readings%ROWTYPE;
BEGIN
  SELECT * INTO quote FROM tip_quotes WHERE id = NEW.quote_id;
  IF NOT FOUND THEN
    RETURN NEW; -- The foreign key refuses it.
  END IF;
  IF quote.collection_mode <> 'collect' OR quote.currency <> 'NGN' OR quote.team_location_id IS NOT NULL
     OR quote.share_agreement_id IS NOT NULL OR quote.app_id IS NOT NULL OR quote.app_fee_minor <> 0 THEN
    RAISE EXCEPTION 'a dollar charge needs a plain naira tip that TipMe collects'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tip_dollar_charges_quote';
  END IF;
  SELECT cushion_bps INTO cushion FROM dollar_tip_settings WHERE id = NEW.setting_id;
  SELECT * INTO reading FROM dollar_rate_readings WHERE id = NEW.reading_id;
  IF NOT coalesce(reading.used, false)
     OR NEW.rate_minor <> (reading.rate_minor * (10000 - cushion)) / 10000 THEN
    RAISE EXCEPTION 'a dollar charge uses the rate that was read, less the cushion in its settings'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tip_dollar_charges_rate';
  END IF;
  IF quote.tip_minor::numeric <> trunc(NEW.tip_minor::numeric * NEW.rate_minor / 10000) * 100 THEN
    RAISE EXCEPTION 'the naira tip is not the dollar tip at its rate'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tip_dollar_charges_value';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tip_dollar_charges_quote BEFORE INSERT ON tip_dollar_charges
  FOR EACH ROW EXECUTE FUNCTION tipme_dollar_charge_matches_quote();
--> statement-breakpoint
-- Only a paid dollar tip is ever exchanged.
CREATE FUNCTION tipme_exchange_needs_dollar_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tip_dollar_payments p WHERE p.tip_id = NEW.tip_id) THEN
    RAISE EXCEPTION 'only a paid dollar tip is exchanged'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'dollar_exchange_tips_paid';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_tips_paid BEFORE INSERT ON dollar_exchange_tips
  FOR EACH ROW EXECUTE FUNCTION tipme_exchange_needs_dollar_payment();
--> statement-breakpoint
-- A dollar tip's naira is not at the partner until it is exchanged, so nothing can be sent to its creator
-- before that, whatever the code does.
CREATE FUNCTION tipme_transfer_after_exchange() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tip_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM tip_dollar_payments p WHERE p.tip_id = NEW.tip_id)
     AND NOT EXISTS (SELECT 1 FROM dollar_exchange_tips x WHERE x.tip_id = NEW.tip_id) THEN
    RAISE EXCEPTION 'a dollar tip moves only after its dollars are exchanged'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'collect_transfers_after_exchange';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER collect_transfers_after_exchange BEFORE INSERT ON collect_transfers
  FOR EACH ROW EXECUTE FUNCTION tipme_transfer_after_exchange();
--> statement-breakpoint
-- A reversal of a dollar tip's naira side (0119's function, with one branch added at the top). Its payment
-- debited awaiting_exchange (the creator's net) and currency_exchange (the rest) and never
-- held_for_recipients, so no reversal of any other tip reaches the branch: those run exactly as 0119.
--   - awaiting_exchange (not exchanged yet) and held_for_recipients (exchanged since) are only credited, for
--     the creator the payment named, together at most their net;
--   - currency_exchange is only credited, at most the whole tip;
--   - platform_clearing (naira that stays with TipMe after the exchange) is only debited, at most what left
--     held_for_recipients;
--   - what TipMe bears is only debited; recipient_payable follows the mirror rule below.
CREATE OR REPLACE FUNCTION tipme_reversal_within_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original uuid;
  account_code text;
  paid numeric;
  taken numeric;
  most numeric;
  holds boolean := false;
  dollars boolean := false;
BEGIN
  SELECT reverses_transaction_id INTO original FROM ledger_transactions WHERE id = NEW.transaction_id;
  IF original IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT code INTO account_code FROM ledger_accounts WHERE id = NEW.account_id;
  SELECT EXISTS (
    SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
     WHERE e.transaction_id = original AND a.code = 'awaiting_exchange' AND e.side = 'debit'
  ) INTO dollars;
  IF dollars AND account_code <> 'recipient_payable' THEN
    IF account_code NOT IN ('awaiting_exchange', 'held_for_recipients', 'currency_exchange',
                            'platform_clearing', 'dispute_loss_expense', 'refund_loss_expense')
       OR NEW.side <> (CASE WHEN account_code IN ('awaiting_exchange', 'held_for_recipients', 'currency_exchange')
                            THEN 'credit' ELSE 'debit' END)::ledger_side THEN
      RAISE EXCEPTION 'a reversal of a dollar tip has a line it can not have'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_reversal_within_payment';
    END IF;
    IF account_code IN ('dispute_loss_expense', 'refund_loss_expense') THEN
      RETURN NULL;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('tipme.reversal.' || original::text, 0));
    IF account_code = 'platform_clearing' THEN
      SELECT coalesce(sum(CASE a.code WHEN 'platform_clearing' THEN e.amount_minor ELSE 0 END), 0),
             coalesce(sum(CASE a.code WHEN 'held_for_recipients' THEN e.amount_minor ELSE 0 END), 0)
        INTO taken, most
        FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE t.reverses_transaction_id = original;
    ELSIF account_code = 'currency_exchange' THEN
      SELECT coalesce(sum(amount_minor), 0) INTO most
        FROM ledger_entries WHERE transaction_id = original AND side = 'debit';
      SELECT coalesce(sum(e.amount_minor), 0) INTO taken
        FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
       WHERE t.reverses_transaction_id = original AND e.account_id = NEW.account_id;
    ELSE
      SELECT coalesce(sum(e.amount_minor), 0) INTO most
        FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
       WHERE e.transaction_id = original AND a.code = 'awaiting_exchange' AND e.side = 'debit'
         AND a.profile_id = (SELECT profile_id FROM ledger_accounts WHERE id = NEW.account_id);
      SELECT coalesce(sum(e.amount_minor), 0) INTO taken
        FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE t.reverses_transaction_id = original
         AND a.code IN ('awaiting_exchange', 'held_for_recipients');
    END IF;
    IF taken > most THEN
      RAISE EXCEPTION 'a reversal takes back at most what a dollar tip put on each account'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_reversal_within_payment';
    END IF;
    RETURN NULL;
  END IF;
  IF account_code = 'provider_clearing' OR account_code = 'provider_fee_expense' THEN
    IF NEW.side <> (CASE account_code WHEN 'provider_clearing' THEN 'credit' ELSE 'debit' END)::ledger_side THEN
      RAISE EXCEPTION 'a reversal only takes money out of the partner balance, and never takes back a fee'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_reversal_within_payment';
    END IF;
    RETURN NULL;
  END IF;
  IF account_code IN ('held_for_recipients', 'platform_clearing', 'dispute_fee_expense',
                      'dispute_loss_expense', 'refund_loss_expense') THEN
    SELECT EXISTS (
      SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
       WHERE e.transaction_id = original AND a.code = 'held_for_recipients' AND e.side = 'debit'
    ) INTO holds;
  END IF;
  IF holds AND account_code <> 'held_for_recipients' THEN
    IF NEW.side <> (CASE account_code WHEN 'platform_clearing' THEN 'credit' ELSE 'debit' END)::ledger_side THEN
      RAISE EXCEPTION 'a reversal of a collected tip only pays out of TipMe''s own balance, as its cost'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_reversal_within_payment';
    END IF;
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tipme.reversal.' || original::text, 0));
  -- What the payment put on this account: credits positive, debits negative.
  SELECT coalesce(sum(CASE side WHEN 'credit' THEN amount_minor ELSE -amount_minor END), 0)
    INTO paid FROM ledger_entries WHERE transaction_id = original AND account_id = NEW.account_id;
  -- What every reversal of the payment, this one included, has put on it.
  SELECT coalesce(sum(CASE e.side WHEN 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
    INTO taken
    FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
   WHERE t.reverses_transaction_id = original AND e.account_id = NEW.account_id;
  -- A payment's credit is taken back by debits; only a held amount (a debit) is taken back by credits.
  IF paid = 0
     OR (paid < 0 AND NOT (holds AND account_code = 'held_for_recipients'))
     OR NEW.side <> (CASE WHEN paid > 0 THEN 'debit' ELSE 'credit' END)::ledger_side
     OR abs(taken) > abs(paid) OR sign(taken) = sign(paid) THEN
    RAISE EXCEPTION 'a reversal takes back at most what the payment put on each account, as its mirror'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_reversal_within_payment';
  END IF;
  RETURN NULL;
END;
$$;
