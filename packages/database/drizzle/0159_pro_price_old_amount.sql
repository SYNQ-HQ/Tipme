-- The owner, 13 Dec 2026: an optional old price staff show struck through next to a Pro price
-- ("was ₦5,000"), above it. Nullable and never seeded: older code never reads or writes it.
-- Numbered 0159 after feat/dashboard-poster-preview's 0158_dashboard_preview, which merges first;
-- its snapshot's prevId is that migration's id.
ALTER TABLE "pro_prices" ADD COLUMN "old_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "pro_prices" ADD CONSTRAINT "pro_prices_old_above" CHECK ("pro_prices"."old_amount_minor" IS NULL OR "pro_prices"."old_amount_minor" > "pro_prices"."amount_minor");