ALTER TABLE "giving_gifts" ADD COLUMN "route" text DEFAULT 'direct' NOT NULL;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "fee_bps" integer;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "fee_minor" bigint;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "organisation_minor" bigint;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "charge_reference" text;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "last_read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD COLUMN "giving_route" text DEFAULT 'direct' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "giving_gifts_charge_reference" ON "giving_gifts" USING btree ("charge_reference") WHERE charge_reference IS NOT NULL;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_route" CHECK (route IN ('direct', 'collect'));--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_price" CHECK ((fee_bps IS NULL AND fee_minor IS NULL AND organisation_minor IS NULL) OR (fee_bps IS NOT NULL AND fee_minor IS NOT NULL AND organisation_minor IS NOT NULL AND fee_bps BETWEEN 0 AND 1000 AND fee_minor >= 0 AND organisation_minor >= 0 AND fee_minor + organisation_minor = amount_minor));--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_collect_priced" CHECK (route <> 'collect' OR fee_minor IS NOT NULL);--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD CONSTRAINT "giving_organisations_route" CHECK (giving_route IN ('direct', 'collect'));
--> statement-breakpoint
-- C5: every organisation that exists before this release is taken to You collect (§5.2).
UPDATE giving_organisations SET giving_route = 'collect';
