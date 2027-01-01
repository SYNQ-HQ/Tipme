CREATE TABLE "business_accountant_visits" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_accountants" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"link_id" uuid NOT NULL,
	"email" text NOT NULL,
	"added_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stopped_at" timestamp with time zone,
	CONSTRAINT "business_accountants_link_id_unique" UNIQUE("link_id")
);
--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" DROP CONSTRAINT "email_code_purpose_lockouts_purpose";--> statement-breakpoint
ALTER TABLE "email_codes" DROP CONSTRAINT "email_codes_purpose";--> statement-breakpoint
ALTER TABLE "business_accountants" ADD CONSTRAINT "business_accountants_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_accountants" ADD CONSTRAINT "business_accountants_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_accountant_visits_expires" ON "business_accountant_visits" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" ADD CONSTRAINT "email_code_purpose_lockouts_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin', 'business_owner_invite', 'browser_unlock', 'business_accountant'));--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin', 'business_owner_invite', 'browser_unlock', 'business_accountant'));