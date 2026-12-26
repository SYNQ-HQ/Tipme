ALTER TABLE "announcements" DROP CONSTRAINT "announcements_kind";--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "template" text DEFAULT 'plain' NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "picture" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "heading" text;--> statement-breakpoint
ALTER TABLE "mail_preferences" ADD COLUMN "updates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_template" CHECK (template IN ('plain', 'greeting', 'tips'));--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_picture" CHECK (picture IN ('none', 'heart-present', 'home-present'));--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_plain" CHECK ((template = 'plain') = (heading IS NULL) AND (template <> 'plain' OR picture = 'none'));--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_kind" CHECK (kind IN ('news', 'service', 'update'));