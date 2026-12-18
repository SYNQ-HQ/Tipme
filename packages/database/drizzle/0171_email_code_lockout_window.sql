-- Code lockout fixes (owner, 18 Dec 2026): wrong email codes count per address AND purpose, and a
-- mistake is forgotten after an hour without another (last_failure_at). A new table rather than a
-- new primary key on email_code_lockouts: the previous release, still running during a blue/green
-- switch, writes that table with ON CONFLICT (email), which a key on (email, purpose) would break
-- on every code check. Nothing in this release reads or writes the old table; a later release
-- drops it.
CREATE TABLE "email_code_purpose_lockouts" (
	"email" text NOT NULL,
	"purpose" text NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"last_failure_at" timestamp with time zone,
	"locked_until" timestamp with time zone,
	CONSTRAINT "email_code_purpose_lockouts_email_purpose_pk" PRIMARY KEY("email","purpose"),
	CONSTRAINT "email_code_purpose_lockouts_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key'))
);--> statement-breakpoint
-- The old rows have no purpose to move under, and hold only short-lived counts and 15-minute
-- locks: they go, so any lock running now ends and every count starts again.
DELETE FROM "email_code_lockouts";
