-- Public API step 8 ("Connect with TipMe", OAuth apps): apps, review revisions, grants, codes and
-- tokens (secrets, codes and tokens kept only as SHA-256 hashes). The four tables that held a key_id
-- for a public call now hold exactly one of key_id or grant_id (num_nonnulls check); existing rows
-- all have a key_id, so they stay valid, and the release before this one (key_id only) keeps working
-- against it. api_idempotency_keys' primary key (key_id, key) becomes two unique constraints, since a
-- primary key column can't be null. Apps get an optional webhook endpoint per mode (app_id).
-- Fix round 1 (review of #558): app logos (oauth_app_logos), a grant's card-testing pause
-- (paused_until), the `scopes` revoke reason and the `developer_app_paused` issue. Every CHECK and
-- foreign key added to a table that already has rows is added NOT VALID (M-9): new and changed rows
-- are checked at once, but no ACCESS EXCLUSIVE scan of the old rows runs while the old release still
-- writes during a blue/green switch. The old rows all pass (they hold a key_id, no grant_id, and
-- known names and kinds), so no VALIDATE is needed; one can run later without blocking writes.
CREATE TABLE "oauth_app_revisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"app_id" uuid NOT NULL,
	"name" text NOT NULL,
	"logo_upload_id" text,
	"website" text NOT NULL,
	"privacy_url" text NOT NULL,
	"redirect_uris" text[] NOT NULL,
	"return_urls" text[] NOT NULL,
	"scopes" text[] NOT NULL,
	"sent_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"decision" text,
	"decided_by" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_app_revisions_decision" CHECK ("oauth_app_revisions"."decision" IS NULL OR "oauth_app_revisions"."decision" IN ('approved', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "oauth_app_logos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_apps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"logo_upload_id" text,
	"kind" text NOT NULL,
	"website" text NOT NULL,
	"privacy_url" text NOT NULL,
	"redirect_uris" text[] NOT NULL,
	"return_urls" text[] DEFAULT '{}' NOT NULL,
	"scopes" text[] NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"client_secret_hash" "bytea",
	"client_secret_last4" text,
	"client_secret_made_at" timestamp with time zone,
	"previous_secret_hash" "bytea",
	"previous_secret_until" timestamp with time zone,
	"review_state" text DEFAULT 'draft' NOT NULL,
	"review_note" text,
	"review_sent_at" timestamp with time zone,
	"review_reason" text,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"state_before_suspension" text,
	"suspended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "oauth_apps_client_id_unique" UNIQUE("client_id"),
	CONSTRAINT "oauth_apps_kind" CHECK ("oauth_apps"."kind" IN ('server', 'public')),
	CONSTRAINT "oauth_apps_review_state" CHECK ("oauth_apps"."review_state" IN ('draft', 'under', 'rejected', 'reviewed', 'suspended')),
	CONSTRAINT "oauth_apps_public_no_secret" CHECK ("oauth_apps"."kind" = 'server' OR ("oauth_apps"."client_secret_hash" IS NULL AND "oauth_apps"."previous_secret_hash" IS NULL)),
	CONSTRAINT "oauth_apps_name" CHECK (char_length("oauth_apps"."name") BETWEEN 1 AND 40),
	CONSTRAINT "oauth_apps_hash" CHECK ("oauth_apps"."client_secret_hash" IS NULL OR octet_length("oauth_apps"."client_secret_hash") = 32),
	CONSTRAINT "oauth_apps_uris" CHECK (cardinality("oauth_apps"."redirect_uris") BETWEEN 1 AND 10 AND cardinality("oauth_apps"."return_urls") <= 10 AND cardinality("oauth_apps"."scopes") >= 1),
	CONSTRAINT "oauth_apps_description" CHECK (char_length("oauth_apps"."description") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "oauth_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"grant_id" uuid NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_codes_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "oauth_codes_hash" CHECK (octet_length("oauth_codes"."code_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "oauth_grants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"app_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"scopes" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"allowed_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"hidden_at" timestamp with time zone,
	"paused_until" timestamp with time zone,
	CONSTRAINT "oauth_grants_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "oauth_grants_mode" CHECK ("oauth_grants"."mode" IN ('test', 'live')),
	CONSTRAINT "oauth_grants_revoked" CHECK (("oauth_grants"."revoked_at" IS NULL) = ("oauth_grants"."revoked_reason" IS NULL)),
	CONSTRAINT "oauth_grants_reason" CHECK ("oauth_grants"."revoked_reason" IS NULL OR "oauth_grants"."revoked_reason" IN ('user', 'app', 'reuse', 'deleted', 'suspended', 'scopes')),
	CONSTRAINT "oauth_grants_scopes" CHECK (cardinality("oauth_grants"."scopes") >= 1)
);
--> statement-breakpoint
CREATE TABLE "oauth_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"grant_id" uuid NOT NULL,
	"code_id" uuid,
	"kind" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"replaced_by" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "oauth_tokens_kind" CHECK ("oauth_tokens"."kind" IN ('access', 'refresh')),
	CONSTRAINT "oauth_tokens_hash" CHECK (octet_length("oauth_tokens"."token_hash") = 32),
	CONSTRAINT "oauth_tokens_used" CHECK ("oauth_tokens"."kind" = 'refresh' OR "oauth_tokens"."used_at" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "developer_limits" DROP CONSTRAINT "developer_limits_name";--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_known";--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" DROP CONSTRAINT "staff_permission_overrides_known";--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" DROP CONSTRAINT "api_idempotency_keys_key_id_key_pk";--> statement-breakpoint
ALTER TABLE "api_checkouts" ALTER COLUMN "key_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ALTER COLUMN "key_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_request_log" ALTER COLUMN "key_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ALTER COLUMN "key_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "api_request_log" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_app_logos" ADD CONSTRAINT "oauth_app_logos_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_app_revisions" ADD CONSTRAINT "oauth_app_revisions_app_id_oauth_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_app_revisions" ADD CONSTRAINT "oauth_app_revisions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD CONSTRAINT "oauth_apps_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_apps" ADD CONSTRAINT "oauth_apps_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD CONSTRAINT "oauth_grants_app_id_oauth_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_grants" ADD CONSTRAINT "oauth_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_code_id_oauth_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."oauth_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_replaced_by_oauth_tokens_id_fk" FOREIGN KEY ("replaced_by") REFERENCES "public"."oauth_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_app_logos_owner" ON "oauth_app_logos" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "oauth_app_logos_created" ON "oauth_app_logos" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_app_revisions_open" ON "oauth_app_revisions" USING btree ("app_id") WHERE decided_at IS NULL;--> statement-breakpoint
CREATE INDEX "oauth_apps_owner" ON "oauth_apps" USING btree ("owner_user_id") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "oauth_apps_review" ON "oauth_apps" USING btree ("review_state","review_sent_at") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "oauth_codes_expires" ON "oauth_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_grants_active" ON "oauth_grants" USING btree ("app_id","user_id","mode") WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE INDEX "oauth_grants_user" ON "oauth_grants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_grants_app" ON "oauth_grants" USING btree ("app_id","mode");--> statement-breakpoint
CREATE INDEX "oauth_tokens_grant_live" ON "oauth_tokens" USING btree ("grant_id") WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE INDEX "oauth_tokens_code" ON "oauth_tokens" USING btree ("code_id");--> statement-breakpoint
CREATE INDEX "oauth_tokens_expires" ON "oauth_tokens" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE cascade ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "api_request_log" ADD CONSTRAINT "api_request_log_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_grant_id_oauth_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grants"("id") ON DELETE cascade ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_app_id_oauth_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."oauth_apps"("id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
CREATE INDEX "api_checkouts_grant_open" ON "api_checkouts" USING btree ("grant_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "dev_test_checkouts_grant_open" ON "dev_test_checkouts" USING btree ("grant_id") WHERE status = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_endpoints_app_mode" ON "webhook_endpoints" USING btree ("app_id","mode") WHERE app_id IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_key_id_key" UNIQUE("key_id","key");--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_grant_id_key" UNIQUE("grant_id","key");--> statement-breakpoint
ALTER TABLE "api_checkouts" ADD CONSTRAINT "api_checkouts_caller" CHECK (num_nonnulls("api_checkouts"."key_id", "api_checkouts"."grant_id") = 1) NOT VALID;--> statement-breakpoint
ALTER TABLE "api_idempotency_keys" ADD CONSTRAINT "api_idempotency_keys_caller" CHECK (num_nonnulls("api_idempotency_keys"."key_id", "api_idempotency_keys"."grant_id") = 1) NOT VALID;--> statement-breakpoint
ALTER TABLE "api_request_log" ADD CONSTRAINT "api_request_log_caller" CHECK (num_nonnulls("api_request_log"."key_id", "api_request_log"."grant_id") = 1) NOT VALID;--> statement-breakpoint
ALTER TABLE "dev_test_checkouts" ADD CONSTRAINT "dev_test_checkouts_caller" CHECK (num_nonnulls("dev_test_checkouts"."key_id", "dev_test_checkouts"."grant_id") = 1) NOT VALID;--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day', 'open_checkouts', 'checkouts_per_hour', 'failed_payments_per_hour', 'live_secret_keys', 'live_publishable_keys', 'webhook_endpoints', 'oauth_apps')) NOT VALID;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review', 'giving.route', 'giving.fees', 'developers.view', 'developers.manage')) NOT VALID;--> statement-breakpoint
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_known" CHECK (permission IN ('issues.view', 'issues.resolve', 'pages.suspend', 'recoveries.cancel', 'analytics.view', 'market.edit', 'audit.view', 'payments.recheck', 'private.view', 'pages.plan', 'search.view', 'fees.manage', 'providers.manage', 'recoveries.manage', 'payouts.resolve', 'email.read', 'email.export', 'payments.repair', 'staff.manage', 'usernames.manage', 'businesses.manage', 'changelog.edit', 'changelog.publish', 'pro.price', 'switches.manage', 'announcements.send', 'collect.view', 'collect.manage', 'giving.manage', 'accounts.reset', 'referrals.view', 'referrals.manage', 'bank_names.review', 'giving.route', 'giving.fees', 'developers.view', 'developers.manage')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused', 'same_bank_notice', 'sign_in_code_spike', 'collect_bank_name', 'partner_app_deauthorized', 'developer_key_paused', 'developer_app_paused', 'giving_bank_name')) NOT VALID;
--> statement-breakpoint
-- ensureOwnerRole runs only when an owner is granted, so the existing owner gets the new permissions
-- here (as 0154 did). Safe to run twice.
INSERT INTO role_permissions (role_id, permission)
SELECT id, p FROM roles, unnest(ARRAY['developers.view', 'developers.manage']) AS p WHERE id = 'owner'
ON CONFLICT DO NOTHING;
