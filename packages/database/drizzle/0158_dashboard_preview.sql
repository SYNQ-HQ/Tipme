CREATE TABLE "dashboard_preview_choices" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"use_new" boolean NOT NULL,
	"changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboard_preview_emails" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"added_by" uuid NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"remove_reason" text,
	CONSTRAINT "dashboard_preview_emails_lower" CHECK ("dashboard_preview_emails"."email" = lower("dashboard_preview_emails"."email")),
	CONSTRAINT "dashboard_preview_emails_reason" CHECK (char_length("dashboard_preview_emails"."reason") > 0),
	CONSTRAINT "dashboard_preview_emails_removed" CHECK ("dashboard_preview_emails"."removed_at" IS NULL OR ("dashboard_preview_emails"."removed_by" IS NOT NULL AND "dashboard_preview_emails"."remove_reason" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "dashboard_preview_choices" ADD CONSTRAINT "dashboard_preview_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_preview_emails" ADD CONSTRAINT "dashboard_preview_emails_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_preview_emails" ADD CONSTRAINT "dashboard_preview_emails_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_preview_emails_listed" ON "dashboard_preview_emails" USING btree ("email") WHERE removed_at IS NULL;