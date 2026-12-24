CREATE TABLE "withdrawal_pins" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"pin_hash" text NOT NULL,
	"version" uuid NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"locked_at" timestamp with time zone,
	"wait_until" timestamp with time zone,
	"set_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "withdrawal_pins_hash" CHECK (pin_hash LIKE 'scrypt$%'),
	CONSTRAINT "withdrawal_pins_failures" CHECK (failures BETWEEN 0 AND 5 AND (failures = 5) = (locked_at IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" DROP CONSTRAINT "email_code_purpose_lockouts_purpose";--> statement-breakpoint
ALTER TABLE "email_codes" DROP CONSTRAINT "email_codes_purpose";--> statement-breakpoint
ALTER TABLE "withdrawal_pins" ADD CONSTRAINT "withdrawal_pins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" ADD CONSTRAINT "email_code_purpose_lockouts_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin'));--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin'));