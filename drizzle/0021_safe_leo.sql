ALTER TABLE "files"
  DROP CONSTRAINT "files_size_range",
  ADD CONSTRAINT "files_size_range" CHECK ("files"."size_bytes" BETWEEN 1 AND CASE WHEN "files"."category" = 'audio' THEN 262144000 ELSE 104857600 END);