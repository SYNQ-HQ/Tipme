-- Inviting an owner needs a code emailed to the owner who invites (25 Dec 2026).
-- The columns come first: their lock makes any invitation the running release is making wait, so none
-- slips in between the statement that cancels the open ones and the check that keeps them out.
ALTER TABLE "business_invitations" ADD COLUMN "owner_code_id" uuid;--> statement-breakpoint
ALTER TABLE "business_invitations" ADD COLUMN "revoked_for_code" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "business_invitations" ADD CONSTRAINT "business_invitations_owner_code_id_unique" UNIQUE("owner_code_id");--> statement-breakpoint
-- OPEN OWNER INVITATIONS (a separate choice): those sent before codes are cancelled, because nobody
-- confirmed them. Whoever sent one sees that, and can send it again with a code. Staff and location
-- manager invitations are untouched. To let them stand instead: remove this one statement and add
-- NOT VALID to the check below.
UPDATE "business_invitations" SET "revoked_at" = now(), "revoked_for_code" = true
 WHERE "manager_role" = 'owner' AND "accepted_at" IS NULL AND "declined_at" IS NULL AND "revoked_at" IS NULL;--> statement-breakpoint
-- Nobody can be waiting to become an owner without a code, whichever release makes the invitation.
ALTER TABLE "business_invitations" ADD CONSTRAINT "business_invitations_owner_code" CHECK (manager_role IS DISTINCT FROM 'owner' OR owner_code_id IS NOT NULL OR accepted_at IS NOT NULL OR declined_at IS NOT NULL OR revoked_at IS NOT NULL);--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" DROP CONSTRAINT "email_code_purpose_lockouts_purpose";--> statement-breakpoint
ALTER TABLE "email_codes" DROP CONSTRAINT "email_codes_purpose";--> statement-breakpoint
ALTER TABLE "email_code_purpose_lockouts" ADD CONSTRAINT "email_code_purpose_lockouts_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin', 'business_owner_invite'));--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_purpose" CHECK (purpose IN ('sign_in', 'email_change', 'recovery_email', 'recovery', 'recovery_new_email', 'payout_destination', 'giving_withdrawal', 'developer_live_key', 'withdrawal_pin', 'business_owner_invite'));
