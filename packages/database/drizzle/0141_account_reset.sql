CREATE TABLE "account_resets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"email" text NOT NULL,
	"token_sha256" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"last_refusal" text,
	"free_rename_used_at" timestamp with time zone,
	"live_again_at" timestamp with time zone,
	CONSTRAINT "account_resets_token_sha256_unique" UNIQUE("token_sha256"),
	CONSTRAINT "account_resets_expiry" CHECK ("account_resets"."expires_at" > "account_resets"."created_at"),
	CONSTRAINT "account_resets_outcome" CHECK (NOT ("account_resets"."confirmed_at" IS NOT NULL AND "account_resets"."cancelled_at" IS NOT NULL)),
	CONSTRAINT "account_resets_cancel_reason" CHECK (("account_resets"."cancelled_at" IS NULL) = ("account_resets"."cancel_reason" IS NULL)),
	CONSTRAINT "account_resets_free_rename" CHECK ("account_resets"."free_rename_used_at" IS NULL OR "account_resets"."confirmed_at" IS NOT NULL),
	CONSTRAINT "account_resets_live_again" CHECK ("account_resets"."live_again_at" IS NULL OR "account_resets"."confirmed_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "payment_account_archive" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"environment" "provider_environment" NOT NULL,
	"provider_account_reference" text,
	"status" "payment_account_status" NOT NULL,
	"manual_payouts_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone NOT NULL,
	"reset_id" uuid NOT NULL,
	CONSTRAINT "payment_account_archive_provider_environment_reference" UNIQUE("provider","environment","provider_account_reference")
);
--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_known";--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" DROP CONSTRAINT "staff_permission_overrides_known";--> statement-breakpoint
ALTER TABLE "account_resets" ADD CONSTRAINT "account_resets_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_resets" ADD CONSTRAINT "account_resets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_resets" ADD CONSTRAINT "account_resets_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_resets" ADD CONSTRAINT "account_resets_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD CONSTRAINT "payment_account_archive_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_account_archive" ADD CONSTRAINT "payment_account_archive_reset_id_account_resets_id_fk" FOREIGN KEY ("reset_id") REFERENCES "public"."account_resets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_resets_open" ON "account_resets" USING btree ("profile_id") WHERE confirmed_at IS NULL AND cancelled_at IS NULL;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset'));--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset'));--> statement-breakpoint
-- ensureOwnerRole runs only when an owner is granted, so the existing owner gets the account reset
-- permission here (as 0136 did for giving.manage; ruling R2). No other role gets it. Safe to run twice.
INSERT INTO role_permissions (role_id, permission)
SELECT id, 'accounts.reset' FROM roles WHERE id = 'owner'
ON CONFLICT DO NOTHING;
