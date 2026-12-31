CREATE TABLE "dollar_exchange_request_tips" (
	"request_id" uuid NOT NULL,
	"tip_id" uuid NOT NULL,
	"dollars_minor" bigint NOT NULL,
	CONSTRAINT "dollar_exchange_request_tips_request_id_tip_id_pk" PRIMARY KEY("request_id","tip_id"),
	CONSTRAINT "dollar_exchange_request_tips_amount" CHECK (dollars_minor > 0)
);
--> statement-breakpoint
CREATE TABLE "dollar_exchange_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"environment" "provider_environment" NOT NULL,
	"quote_reference" text NOT NULL,
	"dollars_minor" bigint NOT NULL,
	"exchange_reference" text,
	"status" text NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dollar_exchange_requests_quote" UNIQUE("provider","quote_reference"),
	CONSTRAINT "dollar_exchange_requests_status" CHECK (status IN ('asked', 'done', 'refused') AND (status = 'asked') = (finished_at IS NULL)
        AND (status <> 'done' OR exchange_reference IS NOT NULL)),
	CONSTRAINT "dollar_exchange_requests_amount" CHECK (dollars_minor > 0)
);
--> statement-breakpoint
ALTER TABLE "dollar_exchange_request_tips" ADD CONSTRAINT "dollar_exchange_request_tips_request_id_dollar_exchange_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."dollar_exchange_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dollar_exchange_request_tips" ADD CONSTRAINT "dollar_exchange_request_tips_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dollar_exchange_request_tips_tip" ON "dollar_exchange_request_tips" USING btree ("tip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dollar_exchange_requests_open" ON "dollar_exchange_requests" USING btree ("provider","environment") WHERE status = 'asked';--> statement-breakpoint
CREATE TRIGGER dollar_exchange_request_tips_append_only BEFORE UPDATE OR DELETE ON dollar_exchange_request_tips
  FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_request_tips_no_truncate BEFORE TRUNCATE ON dollar_exchange_request_tips
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
--> statement-breakpoint
-- What was asked never changes, and a request whose outcome is known never opens or changes again.
CREATE FUNCTION tipme_dollar_exchange_request_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.status <> 'asked'
     OR (NEW.id, NEW.provider, NEW.environment, NEW.quote_reference, NEW.dollars_minor, NEW.asked_at, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.provider, OLD.environment, OLD.quote_reference, OLD.dollars_minor, OLD.asked_at, OLD.created_at)
  THEN RAISE EXCEPTION 'what a dollar exchange asked for, or how it ended, never changes'
    USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_requests_guard BEFORE UPDATE OR DELETE ON dollar_exchange_requests
  FOR EACH ROW EXECUTE FUNCTION tipme_dollar_exchange_request_guard();
--> statement-breakpoint
CREATE TRIGGER dollar_exchange_requests_no_truncate BEFORE TRUNCATE ON dollar_exchange_requests
  FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
