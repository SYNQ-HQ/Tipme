ALTER TABLE "payment_accounts" DROP CONSTRAINT "payment_accounts_receive_only_business";--> statement-breakpoint
ALTER TABLE "payment_accounts" DROP CONSTRAINT "payment_accounts_owner";--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_known";--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" DROP CONSTRAINT "staff_permission_overrides_known";--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_organisation_provider_environment_kind" UNIQUE("organisation_id","provider","environment","receive_only");--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_receive_only_owner" CHECK (NOT receive_only OR business_id IS NOT NULL OR organisation_id IS NOT NULL);--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_owner" CHECK (num_nonnulls(profile_id, business_id, organisation_id) = 1);--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review', 'giving.route', 'giving.fees'));--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review', 'giving.route', 'giving.fees'));
--> statement-breakpoint
-- ensureOwnerRole runs only when an owner is granted, so the existing owner gets the new
-- permissions here (spec §13: owner role only). Safe to run twice.
INSERT INTO role_permissions (role_id, permission)
SELECT id, p FROM roles, unnest(ARRAY['giving.route', 'giving.fees']) AS p WHERE id = 'owner'
ON CONFLICT DO NOTHING;
