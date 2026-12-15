CREATE TABLE "couple_media_usage" (
	"couple_id" uuid PRIMARY KEY NOT NULL,
	"usage_date" varchar(10) NOT NULL,
	"daily_files_count" integer DEFAULT 0 NOT NULL,
	"daily_bytes" bigint DEFAULT 0 NOT NULL,
	"total_files_count" integer DEFAULT 0 NOT NULL,
	"total_bytes" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_jobs_state" (
	"job_key" varchar(100) PRIMARY KEY NOT NULL,
	"cursor" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD COLUMN "resource_id" varchar(512);--> statement-breakpoint
ALTER TABLE "couple_media_usage" ADD CONSTRAINT "couple_media_usage_couple_id_couples_id_fk" FOREIGN KEY ("couple_id") REFERENCES "public"."couples"("id") ON DELETE cascade ON UPDATE no action;