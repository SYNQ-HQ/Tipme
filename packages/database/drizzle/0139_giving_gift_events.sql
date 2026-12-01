CREATE TABLE "giving_gift_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"gift_id" uuid,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_gift_events_provider_event" UNIQUE("provider","provider_event_id")
);
--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "receipt_link_sealed" text;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD COLUMN "checkout_url" text;--> statement-breakpoint
ALTER TABLE "giving_gift_events" ADD CONSTRAINT "giving_gift_events_gift_id_giving_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."giving_gifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "giving_gift_events_gift" ON "giving_gift_events" USING btree ("gift_id");