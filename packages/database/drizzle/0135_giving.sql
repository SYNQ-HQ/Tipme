CREATE TABLE "giving_admins" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"branch_id" uuid,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"lapse_suspended_at" timestamp with time zone,
	CONSTRAINT "giving_admins_role" CHECK (role IN ('owner', 'hq_admin', 'branch_admin', 'finance', 'viewer')),
	CONSTRAINT "giving_admins_branch" CHECK ((role = 'branch_admin') = (branch_id IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "giving_audit_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"subject_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_audit_events_action" CHECK (action IN ('category.add', 'category.change', 'category.archive', 'category.delete', 'branch.add', 'branch.change', 'branch.close', 'branches.on', 'branches.off', 'admin.invite', 'admin.join', 'admin.remove', 'profile.change', 'verification.submit', 'verification.decided', 'plan.change', 'export.csv', 'export.report', 'look.change', 'settings.change'))
);
--> statement-breakpoint
CREATE TABLE "giving_branches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_branches_slug_unique" UNIQUE("organisation_id","slug"),
	CONSTRAINT "giving_branches_id_organisation" UNIQUE("id","organisation_id"),
	CONSTRAINT "giving_branches_slug" CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$'),
	CONSTRAINT "giving_branches_name" CHECK (char_length(name) BETWEEN 1 AND 60),
	CONSTRAINT "giving_branches_city" CHECK (char_length(city) BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "giving_categories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"branch_id" uuid,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"position" integer NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"lapse_archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_categories_slug_unique" UNIQUE("organisation_id","slug"),
	CONSTRAINT "giving_categories_id_organisation" UNIQUE("id","organisation_id"),
	CONSTRAINT "giving_categories_slug" CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$'),
	CONSTRAINT "giving_categories_name" CHECK (char_length(name) BETWEEN 1 AND 40),
	CONSTRAINT "giving_categories_icon" CHECK (icon IN ('coins', 'gift', 'sparkles', 'building', 'heart', 'dots', 'book', 'users', 'home', 'sun', 'star', 'leaf'))
);
--> statement-breakpoint
CREATE TABLE "giving_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"verification_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"bytes" "bytea",
	"object_key" text,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_documents_kind" CHECK (kind IN ('registration_certificate', 'proof_of_authority', 'other')),
	CONSTRAINT "giving_documents_content_type" CHECK (content_type IN ('application/pdf', 'image/png', 'image/jpeg')),
	CONSTRAINT "giving_documents_size" CHECK (size_bytes BETWEEN 1 AND 5242880),
	CONSTRAINT "giving_documents_one_place" CHECK ((bytes IS NULL) <> (object_key IS NULL))
);
--> statement-breakpoint
CREATE TABLE "giving_gifts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"branch_id" uuid,
	"category_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure" text,
	"method" text,
	"source" text NOT NULL,
	"giver_name" text,
	"note" text,
	"purpose_note" text,
	"receipt_email_sealed" text,
	"receipt_email_hint" text,
	"share_contact" boolean DEFAULT false NOT NULL,
	"provider" text NOT NULL,
	"provider_reference" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	CONSTRAINT "giving_gifts_reference_unique" UNIQUE("reference"),
	CONSTRAINT "giving_gifts_provider_reference_unique" UNIQUE("provider_reference"),
	CONSTRAINT "giving_gifts_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "giving_gifts_amount" CHECK (amount_minor > 0),
	CONSTRAINT "giving_gifts_successful_verified" CHECK (status <> 'successful' OR verified_at IS NOT NULL),
	CONSTRAINT "giving_gifts_failure_when_failed" CHECK (failure IS NULL OR status = 'failed'),
	CONSTRAINT "giving_gifts_currency" CHECK (currency = 'NGN'),
	CONSTRAINT "giving_gifts_status" CHECK (status IN ('pending', 'successful', 'failed', 'refunded')),
	CONSTRAINT "giving_gifts_failure" CHECK (failure IS NULL OR failure IN ('not_paid', 'declined', 'amount_mismatch')),
	CONSTRAINT "giving_gifts_method" CHECK (method IS NULL OR method IN ('card', 'bank_transfer')),
	CONSTRAINT "giving_gifts_source" CHECK (source IN ('qr', 'link')),
	CONSTRAINT "giving_gifts_words" CHECK ((giver_name IS NULL OR char_length(giver_name) <= 60) AND (note IS NULL OR char_length(note) <= 140) AND (purpose_note IS NULL OR char_length(purpose_note) <= 80))
);
--> statement-breakpoint
CREATE TABLE "giving_images" (
	"organisation_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"bytes" "bytea",
	"object_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_images_organisation_id_kind_pk" PRIMARY KEY("organisation_id","kind"),
	CONSTRAINT "giving_images_kind" CHECK (kind IN ('logo', 'cover')),
	CONSTRAINT "giving_images_one_place" CHECK ((bytes IS NULL) <> (object_key IS NULL))
);
--> statement-breakpoint
CREATE TABLE "giving_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"role" text NOT NULL,
	"branch_id" uuid,
	"target" text NOT NULL,
	"email_lower" text,
	"code_sha256" text NOT NULL,
	"invited_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"declined_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "giving_invitations_code_sha256_unique" UNIQUE("code_sha256"),
	CONSTRAINT "giving_invitations_role" CHECK (role <> 'owner' AND role IN ('owner', 'hq_admin', 'branch_admin', 'finance', 'viewer') AND (role = 'branch_admin') = (branch_id IS NOT NULL)),
	CONSTRAINT "giving_invitations_target" CHECK (target IN ('email', 'link') AND (target = 'email') = (email_lower IS NOT NULL)),
	CONSTRAINT "giving_invitations_outcome" CHECK ((accepted_at IS NOT NULL)::int + (declined_at IS NOT NULL)::int + (revoked_at IS NOT NULL)::int <= 1 AND (accepted_at IS NULL) = (accepted_by IS NULL))
);
--> statement-breakpoint
CREATE TABLE "giving_organisations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"description" text,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text,
	"country" text DEFAULT 'NG' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"verified_at" timestamp with time zone,
	"verified_by" uuid,
	"suspended_at" timestamp with time zone,
	"suspended_reason" text,
	"logo_path" text,
	"logo_version" integer DEFAULT 0 NOT NULL,
	"cover_path" text,
	"cover_version" integer DEFAULT 0 NOT NULL,
	"plan" text DEFAULT 'free' NOT NULL,
	"pro_lapsed_at" timestamp with time zone,
	"branches_on" boolean DEFAULT false NOT NULL,
	"ask_name" boolean DEFAULT false NOT NULL,
	"other_asks_purpose" boolean DEFAULT false NOT NULL,
	"quick_picks_minor" bigint[] NOT NULL,
	"studio_style" text DEFAULT 'classic' NOT NULL,
	"studio_accent" text,
	"weekly_summary" boolean DEFAULT false NOT NULL,
	"lapse_keep_category_ids" uuid[],
	"lapse_keep_admin_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_organisations_slug_unique" UNIQUE("slug"),
	CONSTRAINT "giving_organisations_slug" CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
	CONSTRAINT "giving_organisations_name" CHECK (char_length(name) BETWEEN 1 AND 80),
	CONSTRAINT "giving_organisations_type" CHECK (type IN ('church', 'mosque', 'other_religious', 'ngo_charity', 'other')),
	CONSTRAINT "giving_organisations_description" CHECK (description IS NULL OR char_length(description) <= 500),
	CONSTRAINT "giving_organisations_contact" CHECK (char_length(contact_name) BETWEEN 1 AND 80 AND char_length(contact_email) BETWEEN 3 AND 254 AND (contact_phone IS NULL OR char_length(contact_phone) <= 32)),
	CONSTRAINT "giving_organisations_country" CHECK (country = 'NG'),
	CONSTRAINT "giving_organisations_status" CHECK (status IN ('pending', 'verified', 'suspended')),
	CONSTRAINT "giving_organisations_suspended" CHECK ((status = 'suspended') = (suspended_at IS NOT NULL) AND (suspended_at IS NULL OR suspended_reason IS NOT NULL)),
	CONSTRAINT "giving_organisations_verified" CHECK (status = 'pending' OR verified_at IS NOT NULL),
	CONSTRAINT "giving_organisations_plan" CHECK (plan IN ('free', 'pro')),
	CONSTRAINT "giving_organisations_quick_picks" CHECK (cardinality(quick_picks_minor) = 3)
);
--> statement-breakpoint
CREATE TABLE "giving_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"grace_days" integer NOT NULL,
	"max_gift_minor" bigint,
	"required_documents" text[] NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"set_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_settings_grace_days" CHECK (grace_days BETWEEN 1 AND 60),
	CONSTRAINT "giving_settings_max_gift" CHECK (max_gift_minor IS NULL OR max_gift_minor > 0),
	CONSTRAINT "giving_settings_reason" CHECK (char_length(reason) > 0)
);
--> statement-breakpoint
CREATE TABLE "giving_slugs" (
	"organisation_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"branch_id" uuid,
	"category_id" uuid,
	CONSTRAINT "giving_slugs_organisation_id_slug_pk" PRIMARY KEY("organisation_id","slug"),
	CONSTRAINT "giving_slugs_slug" CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$'),
	CONSTRAINT "giving_slugs_one_target" CHECK ((branch_id IS NULL) <> (category_id IS NULL))
);
--> statement-breakpoint
CREATE TABLE "giving_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organisation_id" uuid NOT NULL,
	"state" text NOT NULL,
	"registered_name" text,
	"registration_number" text,
	"contact_person" text,
	"authority_note" text,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"staff_note" text,
	CONSTRAINT "giving_verifications_state" CHECK (state IN ('draft', 'submitted', 'more_needed', 'approved')),
	CONSTRAINT "giving_verifications_authority_note" CHECK (authority_note IS NULL OR char_length(authority_note) <= 500),
	CONSTRAINT "giving_verifications_staff_note" CHECK (staff_note IS NULL OR char_length(staff_note) <= 500)
);
--> statement-breakpoint
ALTER TABLE "issues" DROP CONSTRAINT "issues_kind";--> statement-breakpoint
ALTER TABLE "giving_admins" ADD CONSTRAINT "giving_admins_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_admins" ADD CONSTRAINT "giving_admins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_admins" ADD CONSTRAINT "giving_admins_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_admins" ADD CONSTRAINT "giving_admins_branch_org" FOREIGN KEY ("branch_id","organisation_id") REFERENCES "public"."giving_branches"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_audit_events" ADD CONSTRAINT "giving_audit_events_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_audit_events" ADD CONSTRAINT "giving_audit_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_branches" ADD CONSTRAINT "giving_branches_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_categories" ADD CONSTRAINT "giving_categories_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_categories" ADD CONSTRAINT "giving_categories_branch_org" FOREIGN KEY ("branch_id","organisation_id") REFERENCES "public"."giving_branches"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_documents" ADD CONSTRAINT "giving_documents_verification_id_giving_verifications_id_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."giving_verifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_documents" ADD CONSTRAINT "giving_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_branch_org" FOREIGN KEY ("branch_id","organisation_id") REFERENCES "public"."giving_branches"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_gifts" ADD CONSTRAINT "giving_gifts_category_org" FOREIGN KEY ("category_id","organisation_id") REFERENCES "public"."giving_categories"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_images" ADD CONSTRAINT "giving_images_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_invitations" ADD CONSTRAINT "giving_invitations_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_invitations" ADD CONSTRAINT "giving_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_invitations" ADD CONSTRAINT "giving_invitations_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_invitations" ADD CONSTRAINT "giving_invitations_branch_org" FOREIGN KEY ("branch_id","organisation_id") REFERENCES "public"."giving_branches"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD CONSTRAINT "giving_organisations_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_organisations" ADD CONSTRAINT "giving_organisations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_settings" ADD CONSTRAINT "giving_settings_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_slugs" ADD CONSTRAINT "giving_slugs_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_slugs" ADD CONSTRAINT "giving_slugs_branch_org" FOREIGN KEY ("branch_id","organisation_id") REFERENCES "public"."giving_branches"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_slugs" ADD CONSTRAINT "giving_slugs_category_org" FOREIGN KEY ("category_id","organisation_id") REFERENCES "public"."giving_categories"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_verifications" ADD CONSTRAINT "giving_verifications_organisation_id_giving_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."giving_organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_verifications" ADD CONSTRAINT "giving_verifications_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_verifications" ADD CONSTRAINT "giving_verifications_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "giving_admins_open" ON "giving_admins" USING btree ("organisation_id","user_id") WHERE removed_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "giving_admins_one_owner" ON "giving_admins" USING btree ("organisation_id") WHERE role = 'owner' AND removed_at IS NULL;--> statement-breakpoint
CREATE INDEX "giving_admins_user" ON "giving_admins" USING btree ("user_id") WHERE removed_at IS NULL;--> statement-breakpoint
CREATE INDEX "giving_audit_events_organisation_created" ON "giving_audit_events" USING btree ("organisation_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "giving_branches_organisation" ON "giving_branches" USING btree ("organisation_id");--> statement-breakpoint
CREATE INDEX "giving_categories_organisation" ON "giving_categories" USING btree ("organisation_id","position");--> statement-breakpoint
CREATE INDEX "giving_documents_verification" ON "giving_documents" USING btree ("verification_id");--> statement-breakpoint
CREATE INDEX "giving_gifts_organisation_created" ON "giving_gifts" USING btree ("organisation_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "giving_gifts_branch_created" ON "giving_gifts" USING btree ("organisation_id","branch_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "giving_gifts_status_created" ON "giving_gifts" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "giving_invitations_organisation" ON "giving_invitations" USING btree ("organisation_id","created_at");--> statement-breakpoint
CREATE INDEX "giving_invitations_email" ON "giving_invitations" USING btree ("email_lower") WHERE email_lower IS NOT NULL;--> statement-breakpoint
CREATE INDEX "giving_organisations_created_by" ON "giving_organisations" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "giving_organisations_status_created" ON "giving_organisations" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "giving_settings_effective_from" ON "giving_settings" USING btree ("effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "giving_slugs_branch" ON "giving_slugs" USING btree ("branch_id") WHERE branch_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "giving_slugs_category" ON "giving_slugs" USING btree ("category_id") WHERE category_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "giving_verifications_open" ON "giving_verifications" USING btree ("organisation_id") WHERE state <> 'approved';--> statement-breakpoint
CREATE INDEX "giving_verifications_state_submitted" ON "giving_verifications" USING btree ("state","submitted_at");--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_kind" CHECK (kind IN ('payment_mismatch', 'payment_conflict', 'payment_unresolved', 'payment_attempt_unresolved', 'payment_account_unresolved', 'payment_account_setup_failed', 'payment_reversed', 'payment_settlement_currency', 'payout_failed', 'payout_conflict', 'payout_unexpected', 'payout_unresolved', 'payout_fee_short', 'payout_fee_adjusted', 'payout_held', 'provider_in_debt', 'provider_event_conflict', 'stuck_tip', 'unmatched_event', 'pending_recovery', 'message_reported', 'profile_reported', 'account_takeover_reported', 'reserve_empty', 'provider_key_refused', 'staff_acted_alone', 'staff_approval_pending', 'staff_last_approver_removed', 'username_take_back_unnoticed', 'username_take_back_overdue', 'business_waiting', 'business_note_reported', 'share_report', 'balance_below_zero', 'pro_amount_mismatch', 'pro_late_payment', 'pro_conflict', 'pro_reversed', 'support_request', 'pro_collect_unknown', 'pro_refund_failed', 'share_transfer_stuck', 'tip_refund_failed', 'collect_transfer_stuck', 'collect_transfer_review', 'collect_in_debt', 'collect_invariant_broken', 'collect_reserve_low', 'collect_auto_payout_on', 'collect_recon_mismatch', 'collect_same_bank', 'dispute_opened', 'dispute_deadline', 'dispute_fee_unposted', 'collect_refund_gap', 'collect_own_money_wait', 'provider_split_short', 'provider_unconnected_money', 'giving_waiting', 'fee_waiver_ending', 'fee_waivers_paused'));
--> statement-breakpoint
-- Giving's ops settings and audit trail are history (like plan_fee_rates, 0118): never edited,
-- deleted or truncated (test resets opt in). No starting settings row: with none, the coded
-- defaults apply.
CREATE TRIGGER giving_settings_append_only BEFORE UPDATE OR DELETE ON giving_settings
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER giving_settings_no_truncate BEFORE TRUNCATE ON giving_settings
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
CREATE TRIGGER giving_audit_events_append_only BEFORE UPDATE OR DELETE ON giving_audit_events
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER giving_audit_events_no_truncate BEFORE TRUNCATE ON giving_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
