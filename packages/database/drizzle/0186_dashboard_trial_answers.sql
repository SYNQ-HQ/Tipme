CREATE TABLE "dashboard_trial_answers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"card" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"group_name" text NOT NULL,
	"state" text NOT NULL,
	"dashboard" text,
	"ease" text,
	"hard" text[] DEFAULT '{}'::text[] NOT NULL,
	"easier" text,
	"comment" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "dashboard_trial_answers_card" CHECK ("dashboard_trial_answers"."card" IN ('three', 'easier')),
	CONSTRAINT "dashboard_trial_answers_group" CHECK ("dashboard_trial_answers"."group_name" IN ('new', 'old')),
	CONSTRAINT "dashboard_trial_answers_comment" CHECK (char_length("dashboard_trial_answers"."comment") <= 500),
	CONSTRAINT "dashboard_trial_answers_state" CHECK ("dashboard_trial_answers"."state" IN ('asked', 'put_away', 'answered')),
	CONSTRAINT "dashboard_trial_answers_said" CHECK (CASE WHEN "dashboard_trial_answers"."state" = 'answered'
        THEN "dashboard_trial_answers"."dashboard" IS NOT NULL AND "dashboard_trial_answers"."dashboard" IN ('new', 'old') AND CASE "dashboard_trial_answers"."card"
          WHEN 'three' THEN "dashboard_trial_answers"."ease" IS NOT NULL AND "dashboard_trial_answers"."ease" IN ('easy', 'okay', 'hard') AND "dashboard_trial_answers"."easier" IS NULL
          ELSE "dashboard_trial_answers"."easier" IS NOT NULL AND "dashboard_trial_answers"."easier" IN ('new', 'old', 'same') AND "dashboard_trial_answers"."ease" IS NULL AND "dashboard_trial_answers"."hard" = '{}' END
        ELSE "dashboard_trial_answers"."dashboard" IS NULL AND "dashboard_trial_answers"."ease" IS NULL AND "dashboard_trial_answers"."easier" IS NULL AND "dashboard_trial_answers"."comment" IS NULL AND "dashboard_trial_answers"."hard" = '{}' END)
);
--> statement-breakpoint
ALTER TABLE "dashboard_trial_people" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "dashboard_trial_people" ADD COLUMN "first_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dashboard_trial_answers" ADD CONSTRAINT "dashboard_trial_answers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_trial_answers" ADD CONSTRAINT "dashboard_trial_answers_entry_id_dashboard_trial_people_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dashboard_trial_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_trial_answers_once" ON "dashboard_trial_answers" USING btree ("user_id","card");--> statement-breakpoint
ALTER TABLE "dashboard_trial_people" ADD CONSTRAINT "dashboard_trial_people_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;