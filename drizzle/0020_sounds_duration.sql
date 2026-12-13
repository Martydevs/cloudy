ALTER TABLE "sounds" DROP CONSTRAINT "sounds_duration";--> statement-breakpoint
ALTER TABLE "sounds" ADD CONSTRAINT "sounds_duration" CHECK ("sounds"."duration_ms" BETWEEN 1 AND 7200000);