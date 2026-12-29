-- Staff can freeze the withdrawals of an account that has no page (28 Dec 2026): a hold can name the
-- account instead. Only loosens and adds; the table is small, and the release before it runs on this
-- unchanged.
ALTER TABLE "withdrawal_holds" ALTER COLUMN "profile_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawal_holds" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "withdrawal_holds" ADD CONSTRAINT "withdrawal_holds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "withdrawal_holds_user" ON "withdrawal_holds" USING btree ("user_id") WHERE user_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawal_holds" ADD CONSTRAINT "withdrawal_holds_owner" CHECK (num_nonnulls(profile_id, user_id) = 1 AND (user_id IS NULL OR reason = 'account_takeover'));