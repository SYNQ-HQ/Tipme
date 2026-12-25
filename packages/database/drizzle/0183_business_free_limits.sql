CREATE TABLE "business_free_choices" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"location_id" uuid NOT NULL,
	"member_ids" uuid[] NOT NULL,
	"changed_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_members" ADD COLUMN "tips_paused_told_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "free_limit_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "business_free_choices" ADD CONSTRAINT "business_free_choices_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_free_choices" ADD CONSTRAINT "business_free_choices_location_id_business_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."business_locations"("id") ON DELETE no action ON UPDATE no action;