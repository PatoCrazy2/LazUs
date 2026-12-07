CREATE TABLE "monthly_collages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"couple_id" uuid NOT NULL,
	"month_key" varchar(7) NOT NULL,
	"month_start_date" varchar(10) NOT NULL,
	"month_end_date" varchar(10) NOT NULL,
	"status" "weekly_collage_status" DEFAULT 'ready' NOT NULL,
	"media_key" varchar(512),
	"highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activities_count" integer DEFAULT 0 NOT NULL,
	"photos_count" integer DEFAULT 0 NOT NULL,
	"top_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rendered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "monthly_collages" ADD CONSTRAINT "monthly_collages_couple_id_couples_id_fk" FOREIGN KEY ("couple_id") REFERENCES "public"."couples"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_monthly_collages_couple_month" ON "monthly_collages" USING btree ("couple_id","month_key");--> statement-breakpoint
CREATE INDEX "idx_monthly_collages_couple_created" ON "monthly_collages" USING btree ("couple_id","created_at");