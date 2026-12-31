CREATE TABLE "suggestion_marks" (
	"user_id" uuid NOT NULL,
	"mark" text NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"last_on" date NOT NULL,
	"rests_until" timestamp with time zone,
	CONSTRAINT "suggestion_marks_user_id_mark_pk" PRIMARY KEY("user_id","mark"),
	CONSTRAINT "suggestion_marks_times" CHECK (times > 0),
	CONSTRAINT "suggestion_marks_mark" CHECK (mark ~ '^(refused|style):[a-z_]+$')
);
--> statement-breakpoint
ALTER TABLE "suggestion_marks" ADD CONSTRAINT "suggestion_marks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;