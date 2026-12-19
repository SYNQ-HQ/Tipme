-- Public API step 7 (button and links): a tip link's source tag (?src=), kept beside the tip as
-- tip_campaigns is. Expand-only: a new table; nothing existing changes. Shown to the page owner
-- only; written in the same transaction as the tip.
CREATE TABLE "tip_link_tags" (
	"tip_id" uuid PRIMARY KEY NOT NULL,
	"tag" text NOT NULL,
	CONSTRAINT "tip_link_tags_tag_format" CHECK ("tip_link_tags"."tag" ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$')
);
--> statement-breakpoint
ALTER TABLE "tip_link_tags" ADD CONSTRAINT "tip_link_tags_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tip_link_tags_tag" ON "tip_link_tags" USING btree ("tag");