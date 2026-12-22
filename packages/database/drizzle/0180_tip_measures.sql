CREATE TABLE "tip_measures" (
	"tip_id" uuid PRIMARY KEY NOT NULL,
	"amount_choice" text,
	"channel" text,
	"device" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_measures_amount_choice" CHECK ("tip_measures"."amount_choice" IN ('preselected', 'tapped', 'typed')),
	CONSTRAINT "tip_measures_channel" CHECK ("tip_measures"."channel" IN ('qr', 'link', 'instagram', 'x', 'facebook', 'whatsapp', 'search', 'direct', 'other')),
	CONSTRAINT "tip_measures_device" CHECK ("tip_measures"."device" IN ('mobile', 'desktop'))
);
--> statement-breakpoint
ALTER TABLE "tip_measures" ADD CONSTRAINT "tip_measures_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tip_measures_created_at" ON "tip_measures" USING btree ("created_at");