CREATE TABLE "dashboard_trial_people" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"group_name" text NOT NULL,
	"use_new" boolean DEFAULT true NOT NULL,
	"choice_at" timestamp with time zone,
	"reason" text NOT NULL,
	"added_by" uuid NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"remove_reason" text,
	CONSTRAINT "dashboard_trial_people_group" CHECK ("dashboard_trial_people"."group_name" IN ('new', 'old')),
	CONSTRAINT "dashboard_trial_people_lower" CHECK ("dashboard_trial_people"."email" = lower("dashboard_trial_people"."email")),
	CONSTRAINT "dashboard_trial_people_reason" CHECK (char_length("dashboard_trial_people"."reason") > 0),
	CONSTRAINT "dashboard_trial_people_removed" CHECK ("dashboard_trial_people"."removed_at" IS NULL OR ("dashboard_trial_people"."removed_by" IS NOT NULL AND "dashboard_trial_people"."remove_reason" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "dashboard_trial_people" ADD CONSTRAINT "dashboard_trial_people_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_trial_people" ADD CONSTRAINT "dashboard_trial_people_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_trial_people_listed" ON "dashboard_trial_people" USING btree ("email") WHERE removed_at IS NULL;