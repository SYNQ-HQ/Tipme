-- Public API step 13 (developer What's new): a "For developers" note on each changelog entry, working
-- and published copies, each null or 1-1,000 characters. Expand-only: two nullable columns and their
-- checks; nothing existing changes. The docs read only the published copy of live entries.
ALTER TABLE "changelog_entries" ADD COLUMN "developer_text" text;--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN "published_developer_text" text;--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD CONSTRAINT "changelog_entries_developer_text" CHECK ("changelog_entries"."developer_text" IS NULL OR char_length("changelog_entries"."developer_text") BETWEEN 1 AND 1000);--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD CONSTRAINT "changelog_entries_published_developer_text" CHECK ("changelog_entries"."published_developer_text" IS NULL OR char_length("changelog_entries"."published_developer_text") BETWEEN 1 AND 1000);