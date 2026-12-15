# Proposal

## Why

The «Peticiones aprobadas» row keeps showing requests the team already turned into an image, so every Sunday editors scroll
past old requests to find the new ones and risk drawing the same request twice. And when a generated image comes out wrong
(a misplaced line, a typo the editor fixes afterwards), the only way to redo it is to start a whole new generation from
/peticiones, which leaves the bad image behind in the history and in any collection.

## What Changes

- A request that went into a **successfully saved** generated image is marked as **used** (new table
  `prayer_request_usage`, backfilled from existing images) and no longer appears in the «Peticiones aprobadas» row. It stays
  a valid approved photo: its transcript is kept and it can still be regenerated. Failed or cancelled generations mark nothing.
- On `/peticiones/generaciones/:id`, the slide on screen gets **Generar de nuevo** (author of the image or admin). It opens
  the existing transcript review modal with that slide's requests; after a confirmation it queues one new image in the same
  generation and, once that image is saved, **deletes the old one** (row, bucket object and collection entries).
- While the new image is being generated the old one stays visible under an overlay with its status and **Cancelar**; a
  failed or cancelled regeneration keeps the old image.

### Out of scope

- Bringing used requests back to the list (deleting an image from the history does not un-use its requests).
- Regenerating a whole generation at once, or regenerating from the history cards.
- Keeping the old image alongside the new one (the team chose replace).
- Running the migration on any Neon branch (handed to a person).

No new dependency or external service.

## Capabilities

### New Capabilities

- `prayer-request-usage`: which approved requests are listed for a new generation (requests already drawn into a saved image
  are hidden).
- `prayer-image-regeneration`: regenerating the image of one slide of a generation, replacing the previous one.

### Modified Capabilities

None (`openspec/specs/` is empty).

## Impact

- **Database**: new table `prayer_request_usage` (`file_id` PK → `files.id` `ON DELETE CASCADE`, `used_at`), migration
  `0017` with an insert-only backfill. No cron step.
- **Server**: `savePrayerImage` writes the image and the usage rows in one batch; `listPrayerRequests` hides used requests;
  `getPrayerGeneration` returns each group's available requests; `POST /api/peticiones/imagenes` takes `replaceImageId`.
- **App**: `usePrayerImages` (`replaceImageId`), `usePrayerGeneration` (fresh image wins, `replacing`), the generation page
  (button, confirm, review dialog), `PrayerGenerationSlide` (overlay), `PrayerReviewDialog` (`submitLabel`, `removable`),
  `/peticiones` (filters this session's used requests), messages.
