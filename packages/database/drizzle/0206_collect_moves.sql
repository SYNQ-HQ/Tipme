CREATE TABLE "collect_moves" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"status" text DEFAULT 'offered' NOT NULL,
	"reason" text NOT NULL,
	"offered_by" uuid NOT NULL,
	"approved_by" uuid,
	"approval_request_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	CONSTRAINT "collect_moves_status" CHECK (status IN ('offered', 'done', 'withdrawn', 'expired')),
	CONSTRAINT "collect_moves_ended" CHECK ((status = 'offered') = (ended_at IS NULL)),
	CONSTRAINT "collect_moves_expiry" CHECK (expires_at > created_at),
	CONSTRAINT "collect_moves_told" CHECK (told_at IS NULL OR status = 'done')
);
--> statement-breakpoint
ALTER TABLE "payment_account_archive" ALTER COLUMN "reset_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD COLUMN "move_id" uuid;--> statement-breakpoint
ALTER TABLE "collect_moves" ADD CONSTRAINT "collect_moves_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_moves" ADD CONSTRAINT "collect_moves_offered_by_users_id_fk" FOREIGN KEY ("offered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_moves" ADD CONSTRAINT "collect_moves_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collect_moves" ADD CONSTRAINT "collect_moves_approval_request_id_approval_requests_id_fk" FOREIGN KEY ("approval_request_id") REFERENCES "public"."approval_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collect_moves_open" ON "collect_moves" USING btree ("profile_id") WHERE status = 'offered';--> statement-breakpoint
CREATE INDEX "collect_moves_profile" ON "collect_moves" USING btree ("profile_id","created_at");--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD CONSTRAINT "payment_account_archive_move_id_collect_moves_id_fk" FOREIGN KEY ("move_id") REFERENCES "public"."collect_moves"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD CONSTRAINT "payment_account_archive_by" CHECK (num_nonnulls("payment_account_archive"."reset_id", "payment_account_archive"."move_id") = 1);