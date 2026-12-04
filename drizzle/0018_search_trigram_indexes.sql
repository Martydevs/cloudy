-- Change `search-redesign`: índices trigram para las búsquedas por texto de los listados (`ILIKE '%texto%'`).
-- Solo crea índices; pg_trgm ya existe desde 0000.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "songs_title_trgm_idx" ON "songs" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "songs_artist_trgm_idx" ON "songs" USING gin ("artist" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "youtube_videos_title_trgm_idx" ON "youtube_videos" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "youtube_videos_channel_trgm_idx" ON "youtube_videos" USING gin ("channel" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "profiles_name_trgm_idx" ON "profiles" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "profiles_email_trgm_idx" ON "profiles" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_actor_label_trgm_idx" ON "activity_log" USING gin ("actor_label" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_target_label_trgm_idx" ON "activity_log" USING gin ("target_label" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_days_title_trgm_idx" ON "work_days" USING gin ("title" gin_trgm_ops);
