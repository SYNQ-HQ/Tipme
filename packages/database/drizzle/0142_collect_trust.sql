ALTER TABLE "withdrawal_holds" DROP CONSTRAINT "withdrawal_holds_reason";--> statement-breakpoint
ALTER TABLE "collect_settings" ADD COLUMN "allowance_minor" bigint DEFAULT 5000000 NOT NULL;--> statement-breakpoint
CREATE INDEX "issues_same_bank_profile" ON "issues" USING btree (("subject"->>'profileId'),"opened_at") WHERE kind = 'collect_same_bank';--> statement-breakpoint
ALTER TABLE "collect_settings" ADD CONSTRAINT "collect_settings_allowance" CHECK (allowance_minor BETWEEN 0 AND 50000000);--> statement-breakpoint
ALTER TABLE "withdrawal_holds" ADD CONSTRAINT "withdrawal_holds_reason" CHECK (reason IN ('reversal', 'in_debt', 'unexpected_payout', 'account_takeover', 'same_bank'));