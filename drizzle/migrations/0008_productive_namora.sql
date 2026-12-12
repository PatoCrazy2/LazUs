CREATE TABLE "mural_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"couple_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"media_key" varchar(512) NOT NULL,
	"caption" text,
	"logical_date" varchar(10) NOT NULL,
	"month_key" varchar(7) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mural_photos" ADD CONSTRAINT "mural_photos_couple_id_couples_id_fk" FOREIGN KEY ("couple_id") REFERENCES "public"."couples"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mural_photos" ADD CONSTRAINT "mural_photos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_mural_photos_couple_month" ON "mural_photos" USING btree ("couple_id","month_key","created_at");--> statement-breakpoint
CREATE INDEX "idx_mural_photos_user" ON "mural_photos" USING btree ("user_id");