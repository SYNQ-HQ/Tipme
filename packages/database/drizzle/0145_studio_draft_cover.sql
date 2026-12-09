CREATE TABLE "studio_draft_cover_renditions" (
	"profile_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"shape" text NOT NULL,
	"width" integer NOT NULL,
	"bytes" "bytea",
	"object_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studio_draft_cover_renditions_profile_id_shape_width_pk" PRIMARY KEY("profile_id","shape","width"),
	CONSTRAINT "studio_draft_cover_renditions_one_place" CHECK ((bytes IS NULL) <> (object_key IS NULL)),
	CONSTRAINT "studio_draft_cover_renditions_width" CHECK ((shape = 'wide' AND width IN (640, 1080, 1600)) OR (shape = 'tall' AND width IN (480, 720, 960)))
);
--> statement-breakpoint
CREATE TABLE "studio_draft_covers" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"version" integer,
	"bytes" "bytea",
	"object_key" text,
	"phone_framed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studio_draft_covers_action" CHECK ((action = 'replace' AND version IS NOT NULL AND (bytes IS NULL) <> (object_key IS NULL)) OR (action = 'remove' AND version IS NULL AND bytes IS NULL AND object_key IS NULL AND NOT phone_framed))
);
--> statement-breakpoint
ALTER TABLE "studio_draft_cover_renditions" ADD CONSTRAINT "studio_draft_cover_renditions_profile_id_studio_draft_covers_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."studio_draft_covers"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD CONSTRAINT "studio_draft_covers_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "cover_changed_at" timestamp with time zone;--> statement-breakpoint
-- Hand-added backfill: a page with a photo now says when it was set. A page whose photo was
-- removed before this column existed stays null (nothing recorded when).
UPDATE "profiles" SET "cover_changed_at" = "profile_covers"."created_at" FROM "profile_covers" WHERE "profile_covers"."profile_id" = "profiles"."id";
