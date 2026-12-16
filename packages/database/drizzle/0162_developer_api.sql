CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mode" text NOT NULL,
	"kind" text NOT NULL,
	"secret_hash" "bytea" NOT NULL,
	"last4" text NOT NULL,
	"scopes" text[] NOT NULL,
	"allowed_origins" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_keys_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "api_keys_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "api_keys_mode" CHECK ("api_keys"."mode" IN ('test', 'live')),
	CONSTRAINT "api_keys_kind" CHECK ("api_keys"."kind" IN ('secret', 'publishable')),
	CONSTRAINT "api_keys_name" CHECK (char_length("api_keys"."name") BETWEEN 1 AND 60),
	CONSTRAINT "api_keys_hash" CHECK (octet_length("api_keys"."secret_hash") = 32),
	CONSTRAINT "api_keys_last4" CHECK (char_length("api_keys"."last4") = 4),
	CONSTRAINT "api_keys_publishable_scopes" CHECK ("api_keys"."kind" = 'secret' OR "api_keys"."scopes" <@ ARRAY['pages:read', 'checkouts:write']::text[])
);
--> statement-breakpoint
CREATE TABLE "api_request_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "api_request_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"key_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"method" text NOT NULL,
	"route" text NOT NULL,
	"status" integer NOT NULL,
	"request_id" text NOT NULL,
	"duration_ms" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "developer_limits" (
	"plan" text NOT NULL,
	"name" text NOT NULL,
	"value" integer NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by" uuid,
	CONSTRAINT "developer_limits_plan_name_pk" PRIMARY KEY("plan","name"),
	CONSTRAINT "developer_limits_plan" CHECK ("developer_limits"."plan" IN ('free', 'pro', 'business_pro')),
	CONSTRAINT "developer_limits_name" CHECK ("developer_limits"."name" IN ('requests_per_minute', 'requests_per_day')),
	CONSTRAINT "developer_limits_value" CHECK ("developer_limits"."value" BETWEEN 1 AND 1000000),
	CONSTRAINT "developer_limits_reason" CHECK (char_length("developer_limits"."reason") > 0)
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_request_log" ADD CONSTRAINT "api_request_log_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "developer_limits" ADD CONSTRAINT "developer_limits_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_user" ON "api_keys" USING btree ("user_id") WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE INDEX "api_request_log_user_at" ON "api_request_log" USING btree ("user_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "api_request_log_at" ON "api_request_log" USING btree ("at");