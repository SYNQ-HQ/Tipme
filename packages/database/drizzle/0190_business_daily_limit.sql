-- The higher daily withdrawal limit staff may give one business (owner, 28 Dec 2026). Only adds: null, as
-- every business starts, is the usual limit. The release before it runs on this unchanged.
ALTER TABLE "businesses" ADD COLUMN "daily_withdrawal_limit_minor" bigint;--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_daily_withdrawal_limit" CHECK (daily_withdrawal_limit_minor BETWEEN 1 AND 5000000000);