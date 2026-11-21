ALTER TABLE "work_day_slots" ADD COLUMN "status" "work_day_status" DEFAULT 'not_started' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_day_slots" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "work_day_slots" ADD COLUMN "ended_by" text;--> statement-breakpoint
ALTER TABLE "work_day_slots" ADD COLUMN "evidence_file_id" uuid;--> statement-breakpoint
ALTER TABLE "work_days" ADD COLUMN "evidence_folder_id" uuid;--> statement-breakpoint
ALTER TABLE "work_day_slots" ADD CONSTRAINT "work_day_slots_ended_by_profiles_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_day_slots" ADD CONSTRAINT "work_day_slots_evidence_file_id_files_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_days" ADD CONSTRAINT "work_days_evidence_folder_id_folders_id_fk" FOREIGN KEY ("evidence_folder_id") REFERENCES "public"."folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Los días que ya tenían estado lo pasan a sus turnos (los finalizados quedan sin foto: son anteriores al requisito).
UPDATE "work_day_slots" SET "status" = "work_days"."status" FROM "work_days" WHERE "work_days"."id" = "work_day_slots"."work_day_id" AND "work_days"."status" <> 'not_started';
