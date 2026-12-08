CREATE TABLE "referral_attributions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"code_id" uuid NOT NULL,
	"referrer_user_id" uuid NOT NULL,
	"basis" text NOT NULL,
	"browser_hash" text,
	"device_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"page_live_at" timestamp with time zone,
	"qualified_at" timestamp with time zone,
	"excluded_at" timestamp with time zone,
	"excluded_reason" text,
	CONSTRAINT "referral_attributions_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "referral_attributions_basis" CHECK ("referral_attributions"."basis" IN ('cookie', 'device', 'typed'))
);
--> statement-breakpoint
CREATE TABLE "referral_brms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"user_id" uuid NOT NULL,
	"custom" boolean DEFAULT false NOT NULL,
	"switched_off_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_device_marks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"device_hash" text NOT NULL,
	"code_id" uuid NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_flags" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attribution_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolution" text,
	"resolved_by" uuid,
	CONSTRAINT "referral_flags_attribution_kind" UNIQUE("attribution_id","kind"),
	CONSTRAINT "referral_flags_kind" CHECK ("referral_flags"."kind" IN ('same_browser', 'same_device', 'same_bank', 'burst', 'device_collision', 'refunded_after_qualify', 'mark_reused', 'joined_business')),
	CONSTRAINT "referral_flags_resolution" CHECK ("referral_flags"."resolution" IS NULL OR "referral_flags"."resolution" IN ('cleared', 'excluded'))
);
--> statement-breakpoint
CREATE TABLE "referral_settings" (
	"id" smallint PRIMARY KEY NOT NULL,
	"min_tips" integer DEFAULT 2 NOT NULL,
	"min_total_minor" bigint DEFAULT 200000 NOT NULL,
	"window_days" integer DEFAULT 90 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "referral_settings_single" CHECK ("referral_settings"."id" = 1),
	CONSTRAINT "referral_settings_positive" CHECK ("referral_settings"."min_tips" > 0 AND "referral_settings"."min_total_minor" >= 0 AND "referral_settings"."window_days" > 0)
);
--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_known";--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" DROP CONSTRAINT "staff_permission_overrides_known";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "device_fingerprint" text;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_code_id_referral_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."referral_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_referrer_user_id_users_id_fk" FOREIGN KEY ("referrer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_brms" ADD CONSTRAINT "referral_brms_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_brms" ADD CONSTRAINT "referral_brms_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_device_marks" ADD CONSTRAINT "referral_device_marks_code_id_referral_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."referral_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_flags" ADD CONSTRAINT "referral_flags_attribution_id_referral_attributions_id_fk" FOREIGN KEY ("attribution_id") REFERENCES "public"."referral_attributions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_flags" ADD CONSTRAINT "referral_flags_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_settings" ADD CONSTRAINT "referral_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "referral_attributions_referrer" ON "referral_attributions" USING btree ("referrer_user_id","created_at");--> statement-breakpoint
CREATE INDEX "referral_attributions_code" ON "referral_attributions" USING btree ("code_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_brms_open_user" ON "referral_brms" USING btree ("user_id") WHERE ends_on IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "referral_codes_code_upper" ON "referral_codes" USING btree (upper("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "referral_codes_live_user" ON "referral_codes" USING btree ("user_id") WHERE switched_off_at IS NULL;--> statement-breakpoint
CREATE INDEX "referral_device_marks_device" ON "referral_device_marks" USING btree ("device_hash","expires_at");--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage'));--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage'));
--> statement-breakpoint
-- ensureOwnerRole runs only when an owner is granted, so the existing owner gets both referral permissions here
-- (as 0109 did for announcements.send). Safe to run twice.
INSERT INTO role_permissions (role_id, permission)
SELECT id, 'referrals.view' FROM roles WHERE id = 'owner'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission)
SELECT id, 'referrals.manage' FROM roles WHERE id = 'owner'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- The one settings row (defaults 2 tips, ₦2,000, 90 days); staff change it from ops.
INSERT INTO referral_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
