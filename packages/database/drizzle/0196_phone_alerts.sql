CREATE TABLE "phone_alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"href" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "phone_alerts_once" UNIQUE("phone_id","dedupe_key"),
	CONSTRAINT "phone_alerts_kind" CHECK (kind IN ('tips', 'withdrawals', 'account')),
	CONSTRAINT "phone_alerts_status" CHECK ("phone_alerts"."status" IN ('pending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "phones" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"token" text NOT NULL,
	"tips" boolean DEFAULT true NOT NULL,
	"withdrawals" boolean DEFAULT true NOT NULL,
	"account" boolean DEFAULT true NOT NULL,
	"details" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "phones_session" UNIQUE("session_id"),
	CONSTRAINT "phones_token" UNIQUE("token"),
	CONSTRAINT "phones_platform" CHECK (platform IN ('ios', 'android'))
);
--> statement-breakpoint
ALTER TABLE "phone_alerts" ADD CONSTRAINT "phone_alerts_phone_id_phones_id_fk" FOREIGN KEY ("phone_id") REFERENCES "public"."phones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phones" ADD CONSTRAINT "phones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phones" ADD CONSTRAINT "phones_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "phone_alerts_due" ON "phone_alerts" USING btree ("next_attempt_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "phone_alerts_created" ON "phone_alerts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "phones_user" ON "phones" USING btree ("user_id");