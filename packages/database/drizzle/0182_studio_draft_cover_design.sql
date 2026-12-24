ALTER TABLE "studio_draft_covers" DROP CONSTRAINT "studio_draft_covers_action";--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD COLUMN "design" text;--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD COLUMN "colour" text;--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD COLUMN "animation" text;--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD COLUMN "motion" text;--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD CONSTRAINT "studio_draft_covers_design" CHECK ((action = 'design' AND (design IS NULL OR animation IS NULL) AND (motion IS NULL OR animation IS NOT NULL)) OR (design IS NULL AND colour IS NULL AND animation IS NULL AND motion IS NULL));--> statement-breakpoint
ALTER TABLE "studio_draft_covers" ADD CONSTRAINT "studio_draft_covers_action" CHECK ((action = 'replace' AND version IS NOT NULL AND (bytes IS NULL) <> (object_key IS NULL)) OR (action IN ('remove', 'design') AND version IS NULL AND bytes IS NULL AND object_key IS NULL AND NOT phone_framed));