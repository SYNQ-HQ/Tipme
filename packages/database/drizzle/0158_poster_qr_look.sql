ALTER TABLE "profiles" ADD COLUMN "qr_code_colour" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "qr_card_colour" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "qr_show_handle" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_qr_code_colour" CHECK (qr_code_colour IN ('classic', 'purple', 'black'));--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_qr_card_colour" CHECK (qr_card_colour IN ('white', 'black', 'purple'));