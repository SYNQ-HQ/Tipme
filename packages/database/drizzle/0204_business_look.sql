CREATE TABLE "business_covers" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"bytes" "bytea",
	"object_key" text,
	"small" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_covers_one_place" CHECK ((bytes IS NULL) <> (object_key IS NULL))
);
--> statement-breakpoint
CREATE TABLE "business_looks" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"colour" text,
	"welcome" text,
	"cover_version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_looks_colour" CHECK (colour IN ('purple', 'pepper', 'leaf', 'ocean', 'coffee', 'black')),
	CONSTRAINT "business_looks_welcome" CHECK (char_length(welcome) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "business_place_looks" (
	"location_id" uuid PRIMARY KEY NOT NULL,
	"hours" jsonb,
	"photo_version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_place_photos" (
	"location_id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"bytes" "bytea",
	"object_key" text,
	"small" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_place_photos_one_place" CHECK ((bytes IS NULL) <> (object_key IS NULL))
);
--> statement-breakpoint
ALTER TABLE "business_covers" ADD CONSTRAINT "business_covers_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_looks" ADD CONSTRAINT "business_looks_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_place_looks" ADD CONSTRAINT "business_place_looks_location_id_business_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."business_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_place_photos" ADD CONSTRAINT "business_place_photos_location_id_business_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."business_locations"("id") ON DELETE no action ON UPDATE no action;