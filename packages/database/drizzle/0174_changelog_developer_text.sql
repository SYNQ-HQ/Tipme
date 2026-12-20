-- Public API step 13 (developer What's new): a "For developers" note on each changelog entry, working
-- and published copies, each null or 1-1,000 characters. Expand-only: two nullable columns and their
-- checks, and a trigger that publishes the note with its revision; nothing existing changes. The docs
-- read only the published copy of live entries.
ALTER TABLE "changelog_entries" ADD COLUMN "developer_text" text;--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN "published_developer_text" text;--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD CONSTRAINT "changelog_entries_developer_text" CHECK ("changelog_entries"."developer_text" IS NULL OR char_length("changelog_entries"."developer_text") BETWEEN 1 AND 1000);--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD CONSTRAINT "changelog_entries_published_developer_text" CHECK ("changelog_entries"."published_developer_text" IS NULL OR char_length("changelog_entries"."published_developer_text") BETWEEN 1 AND 1000);--> statement-breakpoint
-- Approving a revision publishes its note with it, whichever release approves: during a blue/green
-- deploy the old release still approves and doesn't know the note (review round 1, m3). The new
-- release sets the same value itself, so this changes nothing for it.
CREATE FUNCTION changelog_publish_developer_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.published_developer_text := NEW.developer_text;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER changelog_publish_developer_text BEFORE UPDATE OF published_revision ON changelog_entries
  FOR EACH ROW
  WHEN (NEW.published_revision IS DISTINCT FROM OLD.published_revision AND NEW.published_revision = NEW.revision)
  EXECUTE FUNCTION changelog_publish_developer_text();
