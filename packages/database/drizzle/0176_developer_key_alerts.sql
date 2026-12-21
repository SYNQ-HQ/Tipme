-- Public API step 10 (Ops → Developers and GitHub secret scanning): developer_key_alerts records each
-- time a key was found in public (GitHub) or sent from a browser, and what TipMe did, one row per key
-- and place (unique key_id, dedupe), kept one year. api_keys gains revoked_by and revoked_reason for
-- a key revoked by staff or by GitHub's report. The new columns are null on every existing row, and
-- the foreign key and CHECK on api_keys are added NOT VALID (as 0175, M-9): new and changed rows are
-- checked at once, without a scan of the old rows while the old release still writes.
CREATE TABLE "developer_key_alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"source" text,
	"url" text,
	"dedupe" text NOT NULL,
	"owner_emailed" boolean NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	"handled_by" uuid,
	"handled_note" text,
	CONSTRAINT "developer_key_alerts_key_dedupe" UNIQUE("key_id","dedupe"),
	CONSTRAINT "developer_key_alerts_kind" CHECK ("developer_key_alerts"."kind" IN ('github', 'browser')),
	CONSTRAINT "developer_key_alerts_outcome" CHECK ("developer_key_alerts"."outcome" IN ('revoked', 'kept_test', 'already_revoked', 'refused_browser')),
	CONSTRAINT "developer_key_alerts_source" CHECK ("developer_key_alerts"."source" IS NULL OR char_length("developer_key_alerts"."source") BETWEEN 1 AND 40),
	CONSTRAINT "developer_key_alerts_url" CHECK ("developer_key_alerts"."url" IS NULL OR (char_length("developer_key_alerts"."url") <= 2048 AND "developer_key_alerts"."url" LIKE 'https://%')),
	CONSTRAINT "developer_key_alerts_note" CHECK ("developer_key_alerts"."handled_note" IS NULL OR char_length("developer_key_alerts"."handled_note") BETWEEN 1 AND 500),
	CONSTRAINT "developer_key_alerts_handled" CHECK (("developer_key_alerts"."handled_at" IS NULL) = ("developer_key_alerts"."handled_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "revoked_by" uuid;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "revoked_reason" text;--> statement-breakpoint
ALTER TABLE "developer_key_alerts" ADD CONSTRAINT "developer_key_alerts_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "developer_key_alerts" ADD CONSTRAINT "developer_key_alerts_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "developer_key_alerts_found" ON "developer_key_alerts" USING btree ("found_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "developer_key_alerts_open" ON "developer_key_alerts" USING btree ("found_at") WHERE handled_at IS NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_revoked_reason" CHECK ("api_keys"."revoked_reason" IS NULL OR "api_keys"."revoked_reason" IN ('leaked', 'abuse', 'other', 'github')) NOT VALID;