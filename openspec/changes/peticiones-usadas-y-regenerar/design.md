# Design

## Context

Peticiones lists approved guest photos (`listPrayerRequests`), the team reviews their transcripts and generates images in
groups of up to four, grouped by a generation (`prayer_generations`). Images live in `prayer_images` (`file_ids` without FK)
and are purged after 30 days unless kept in a collection. The generation page shows the newest image per group.

## Decisions

### D1. "Used" is its own table, not derived from `prayer_images`

`prayer_request_usage (file_id PK → files.id ON DELETE CASCADE, used_at)`. Deriving "used" from `prayer_images.file_ids`
would bring requests back after the 30-day purge or after an image is deleted from the history. A boolean on `files` would
mix a Peticiones concern into the drive table. The cascade means no cron step. Migration `0017` adds an insert-only backfill
from `prayer_images` (joined to `files`, `ON CONFLICT DO NOTHING`).

### D2. Usage is written with the image, in one batch

`savePrayerImage` runs `db.batch([insert image, INSERT … SELECT FROM files WHERE id IN (…) ON CONFLICT DO NOTHING])`. The
`SELECT FROM files` makes a photo purged mid-generation a no-op instead of an FK error. If the batch fails, the uploaded
object is deleted and the answer is `502 save_failed`, as today. Only a saved image marks usage.

### D3. Only the list hides used requests

`NOT EXISTS (… prayer_request_usage …)` is added to `listPrayerRequests` only, not to `visible()`, so eligibility,
transcripts and generation creation keep accepting used requests (needed by D4). The keyset is unchanged.
In the browser `/peticiones` also filters by the file ids of images saved in this session (`PRAYER_HISTORY_ADDED_KEY`), so
a request disappears at once even with a cached first page.

### D4. «Generar de nuevo» replaces, after the new image is saved

`POST /api/peticiones/imagenes { fileIds, generationId, replaceImageId }`. `replaceImageId` requires `generationId` (422).
Before spending credit (after the rate limit and `assertPrayerGenerationGroup`) `assertReplaceablePrayerImage` checks that
the target belongs to the generation with the same requests (`409 generation_mismatch`) and that the caller is its author or
an admin (`403`). A target that no longer exists is tolerated (someone replaced it already). After `savePrayerImage` the old
image is deleted (row, then object; collection items cascade); a failure is logged as `[prayer-image] replace_failed` and the
request still succeeds: the generation shows the newest image per group anyway. No new error codes.

Alternatives: keeping both images (rejected by the team: duplicates in the history), deleting before generating (a failed
generation would lose the image).

### D5. Generation payload carries the group's requests

`PrayerGenerationGroup.requests: PrayerRequest[]` (still-available photos), loaded with one extra parallel query
(`loadRequestsByIds`: `visible()` + `inArray`), so the page can open the review dialog without another endpoint. Three
statements per read, no N+1. Fewer requests than `fileIds` disables the action.

### D6. Client state

- `usePrayerImages`: `PrayerImageItem.replaceImageId`; on success the replaced image is removed from
  `PRAYER_HISTORY_ADDED_KEY` and the collections are refreshed.
- `usePrayerGeneration`: the freshest image wins (`fresh ?? server`), and a slide with an image exposes its queue item as
  `replacing` while keeping `state: 'ready'` (counts unchanged).
- The page reuses `LazyPrayerReviewDialog` (behind `v-if`) with `submitLabel` and `removable: false` (the group is fixed).
  Its «Generar» asks `useConfirm` (danger) before queueing.

## Performance

`/peticiones/generaciones/[id]` only adds a button and a lazy dialog already in the app; the overlay is a few elements in
`PrayerGenerationSlide`. The 250 KB per-route budget is unchanged. The list query adds an indexed `NOT EXISTS` on a PK.

## Risks

- A replaced image that was saved to the drive stays there (drive files are independent copies). Accepted.
- Two people regenerating the same slide at once: both save, the second finds the target gone or deletes the first's new
  image only if it is the target; the newest image wins on the page. Accepted.
