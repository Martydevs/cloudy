CREATE TABLE "prayer_request_usage" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prayer_request_usage" ADD CONSTRAINT "prayer_request_usage_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Backfill (solo inserta): las peticiones que ya están en alguna imagen guardada cuentan como usadas desde su primera imagen.
INSERT INTO "prayer_request_usage" ("file_id", "used_at")
SELECT f."id", min(p."created_at")
FROM "prayer_images" p
CROSS JOIN LATERAL unnest(p."file_ids") AS x("id")
JOIN "files" f ON f."id" = x."id"
GROUP BY f."id"
ON CONFLICT DO NOTHING;
