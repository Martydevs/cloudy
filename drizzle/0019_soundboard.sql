-- Change `soundboard`: panel de sonidos (sonidos, favoritos, packs), carpeta del sistema y packs como material de un día.
-- Solo agrega; la única sustitución es el CHECK de work_day_materials (el anterior es un subconjunto del nuevo).
CREATE TABLE "sound_collection_items" (
	"collection_id" uuid NOT NULL,
	"sound_id" uuid NOT NULL,
	"added_by" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sound_collection_items_collection_id_sound_id_pk" PRIMARY KEY("collection_id","sound_id")
);
--> statement-breakpoint
CREATE TABLE "sound_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sound_collections_name_length" CHECK (char_length("sound_collections"."name") BETWEEN 1 AND 60 AND "sound_collections"."name" = btrim("sound_collections"."name"))
);
--> statement-breakpoint
CREATE TABLE "sound_favorites" (
	"user_id" text NOT NULL,
	"sound_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sound_favorites_user_id_sound_id_pk" PRIMARY KEY("user_id","sound_id")
);
--> statement-breakpoint
CREATE TABLE "sounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"file_id" uuid NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sounds_name_length" CHECK (char_length("sounds"."name") BETWEEN 1 AND 60 AND "sounds"."name" = btrim("sounds"."name")),
	CONSTRAINT "sounds_category_length" CHECK (char_length("sounds"."category") BETWEEN 1 AND 40 AND "sounds"."category" = btrim("sounds"."category")),
	CONSTRAINT "sounds_duration" CHECK ("sounds"."duration_ms" BETWEEN 1 AND 30000)
);
--> statement-breakpoint
ALTER TABLE "work_day_materials" DROP CONSTRAINT "work_day_materials_one_ref";--> statement-breakpoint
ALTER TABLE "folders" ADD COLUMN "system_key" text;--> statement-breakpoint
ALTER TABLE "work_day_materials" ADD COLUMN "sound_collection_id" uuid;--> statement-breakpoint
ALTER TABLE "sound_collection_items" ADD CONSTRAINT "sound_collection_items_collection_id_sound_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."sound_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_collection_items" ADD CONSTRAINT "sound_collection_items_sound_id_sounds_id_fk" FOREIGN KEY ("sound_id") REFERENCES "public"."sounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_collection_items" ADD CONSTRAINT "sound_collection_items_added_by_profiles_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_collections" ADD CONSTRAINT "sound_collections_created_by_profiles_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_favorites" ADD CONSTRAINT "sound_favorites_user_id_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_favorites" ADD CONSTRAINT "sound_favorites_sound_id_sounds_id_fk" FOREIGN KEY ("sound_id") REFERENCES "public"."sounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sounds" ADD CONSTRAINT "sounds_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sounds" ADD CONSTRAINT "sounds_created_by_profiles_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sound_collection_items_sound_idx" ON "sound_collection_items" USING btree ("sound_id");--> statement-breakpoint
CREATE INDEX "sound_collections_updated_idx" ON "sound_collections" USING btree ("updated_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "sound_favorites_sound_idx" ON "sound_favorites" USING btree ("sound_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sounds_file_id_key" ON "sounds" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "sounds_category_name_idx" ON "sounds" USING btree ("category","name","id");--> statement-breakpoint
ALTER TABLE "work_day_materials" ADD CONSTRAINT "work_day_materials_sound_collection_id_sound_collections_id_fk" FOREIGN KEY ("sound_collection_id") REFERENCES "public"."sound_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "folders_system_key_key" ON "folders" USING btree ("system_key") WHERE "folders"."system_key" IS NOT NULL AND "folders"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "work_day_materials_sound_collection_key" ON "work_day_materials" USING btree ("work_day_id","sound_collection_id") WHERE "work_day_materials"."sound_collection_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "work_day_materials_sound_collection_idx" ON "work_day_materials" USING btree ("sound_collection_id");--> statement-breakpoint
ALTER TABLE "work_day_materials" ADD CONSTRAINT "work_day_materials_one_ref" CHECK (num_nonnulls("work_day_materials"."song_collection_id", "work_day_materials"."youtube_playlist_id", "work_day_materials"."folder_id", "work_day_materials"."sound_collection_id") = 1);