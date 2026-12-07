# Design

## Context

- The drive already accepts audio (`mp3 wav m4a aac ogg`, category `audio`, up to 100 MB). Uploads are ticket →
  direct PUT to the bucket → `complete`; `GET /api/files/:id/content` answers a 302 to a presigned URL (15 min), and the
  bucket CORS already allows `GET` from the site origin.
- Calendar material is a reference row in `work_day_materials` (exactly one of three FKs, cascade, per-day unique
  indexes), read in one `db.batch` per day (`dayMaterialQueries`) and counted by `materialCountSql`.
- Collections already exist for songs and prayer images (`song-collections.ts`): any member creates, author or admin
  edits, counts by correlated subquery, no N+1.
- A work day's evidence folder (`ensureEvidenceFolder`) is the precedent for «a system-created drive folder».
- Search: `search-areas.ts` / `search-sources.ts` give each page its area; full lists are fetched once per opening and
  filtered with `matchesText`; pages read their filter from `?buscar=` through `usePageSearch`.
- `AGENTS.md` governs: 250 KB gzip per route, mobile first (360 px, 44 px targets), four states, Spanish copy, SQL only in
  `server/utils`, no new activity-enum value, agents never run destructive SQL.

## Goals / Non-Goals

**Goals:**

- Tap a card and hear the sound with no perceptible delay; stop everything with one button.
- Reuse the drive for storage, trash for deletion, collections' shape for packs, calendar material for the link.
- One new dependency (howler), loaded only in the browser and only on this page.

**Non-Goals:**

- Playback that survives leaving the page (no mini-player in the shell): leaving `/soundboard` stops every sound.
- Live sync between members (the list refreshes on load, after each own change and on a manual retry).
- A hard-delete path for sounds: the drive trash and its 30-day purge are the only way out.
- Server-side audio inspection or transcoding: the server checks type and size, the duration is reported by the browser.

## Decisions

### D1. Audio lives in the drive; a `sounds` row adds only the soundboard metadata

`sounds(id, name, category, file_id UNIQUE → files ON DELETE CASCADE, duration_ms, created_by, created_at)`. The audio is
a normal `files` row in a root folder «Soundboard» that is found through `folders.system_key = 'soundboard'`
(partial unique index `WHERE system_key IS NOT NULL AND deleted_at IS NULL`). `POST /api/soundboard/carpeta`
(`ensureSoundboardFolder`) returns it, creating it on first use or when the old one is in the trash (a name taken by a
person's own folder gets the usual ` (2)` suffix through `takenNames` / `withSuffix` / `retryOnUniqueViolation`).

*Alternatives considered*: (a) a one-row settings table for the folder id: an extra table for one value; (b) a
`work_days`-style FK: there is no owning row to hang it on; (c) a hidden bucket prefix with its own storage helpers:
duplicates upload, trash and presign logic, and the team could not see or reuse the files in the drive.

### D2. Each batch row uses the existing drive upload and registration

The lazy dialog appends files from each selection into a vertical list. A stable row key keeps its Regle form, derived
name, category suggestions, file validation, progress and result associated with the selected file. File metadata is
read in the browser from an object URL. A row with invalid metadata stays visible with its error and can be removed.
On submit the dialog processes eligible rows one at a time. Each row (1) validates its name, category, format, 5 MB and
30 s limits, (2) asks `POST /api/soundboard/carpeta`, (3) uploads through the existing path
(`/api/uploads` → PUT → `complete`, `source: 'soundboard'` in the `file.upload` activity), then (4)
`POST /api/soundboard/sonidos { fileId, name, category, durationMs }`. Step 4 checks in one statement that the file is
ready, `category = 'audio'`, in the current Soundboard folder, uploaded by the caller, `size_bytes ≤ 5 MB`, not already
a sound, and that the team has fewer than 300 sounds; anything else is `409 sound_invalid` / `409 soundboard_full` and
**the audio is trashed by the dialog** so no stray file remains. Other registration failures retain the file id on its
row for a registration-only retry. Removing the row or closing the dialog discards any retained unregistered audio.
An incomplete upload releases its ticket. Each successful registration updates the page immediately and leaves a
completed row in the open dialog. Subsequent submissions skip completed rows. Requests and failures remain local to a
row, so validation or upload failure never aborts the remaining rows.

The dialog and its rows stay in the existing lazy chunk, keeping their code outside the page's initial 250 KB JS
budget. The batch uses the existing API, database schema and storage configuration.

Category: `normalizeCategory` (shared, pure) trims, collapses spaces and compares with a case- and accent-insensitive
key; the server reuses the stored spelling of an existing category with the same key, so «juegos» never creates a second
«Juegos». The dialog's combobox suggests the existing ones.

*Alternative considered*: a `sound_categories` table. Rejected (YAGNI): categories have no attributes of their own, the
chips come from `SELECT DISTINCT`, and an unused category simply disappears.

### D3. One full list, filtered in the browser

`GET /api/soundboard/sonidos` returns every visible sound (file not in the trash) with `isFavorite` for the caller, in
one query ordered by `(category, name, id)`, no pagination: the team is capped at 300 sounds (`SOUND_MAX_COUNT`,
`409 soundboard_full`), the payload is about 40 KB, and filtering must be instant while live. Chips, `?buscar=` and
`?pack=` are applied with `matchesText` and a pack's `soundIds`. SSR renders the list through `useFetch`
(`key: 'soundboard-sounds'`); optimistic changes (star, delete) go through `useState`, not a local ref, per the
`useFetch` sharing gotcha in `AGENTS.md`. The Global search panel gets the same list once per opening through
`useApi()` and a new `soundboard` area (`sound`, `collection` categories).

*Alternative considered*: server-side `q` / cursor pagination like Archivos. Rejected: a round trip per keystroke is
the wrong trade-off for a live tool, and 300 rows is small.

### D4. Playback: howler on Web Audio, one registry in the browser

`app/utils/sound-engine.ts` is the only file that imports `howler` (dynamic `import()` inside a function, like
`heic-to`; `architecture.spec.ts` enforces it). `useSoundPlayer` (state in `useState('soundboard-player')`; `Howl`
instances and timers in a module map) owns:

- **Load**: `new Howl({ src: ["/api/files/<fileId>/content"], format: [ext], html5: false, preload })`: Web Audio
  decodes the whole file, so the start is instant. The URL is the existing 302; the XHR follows it to the bucket (CORS
  `GET` already allowed). Preload budget: favorites, then the active pack, then the sounds in view, up to a total
  of 180 s of audio (`SOUND_PRELOAD_BUDGET_MS`); the rest loads on first tap and the card shows a spinner. Decoded
  audio is about 10 MB per 30 s stereo, so the budget bounds memory on phones. The buffers are unloaded when the page
  unmounts.
- **Play / pause**: one `Howl` and one active play id per sound; the card button toggles. Sounds overlap freely.
- **Progress**: `useRafFn` that runs only while at least one sound plays and writes `position` for the playing ids
  (a card shows `0:03 / 0:05` and a `progress` element; the idle waveform is decorative, drawn from the id by the pure
  `waveformBars(id)`).
- **Global controls**: `pauseAll` pauses every playing id and remembers them in `pausedByGlobal`; `resumeAll` plays
  only those; `stopAll` calls `stop()` on every instance and clears both sets; `Howler.volume(v)` sets the global volume,
  stored with `useLocalStorage('soundboard-volume', 0.7, { initOnMounted: true })` so the SSR markup never disagrees
  with the browser. A sound that ends, errors or is deleted leaves `pausedByGlobal`. The bar shows **one** Pause / Resume
  button: it emits `pause` while `anyPlaying` and `resume` otherwise (disabled when nothing plays and `canResume` is false),
  so the composable API stays `pauseAll` / `resumeAll` / `stopAll`.
- **Failure**: `loaderror` / `playerror` set the card to `error` (retry button → `unload()` and load again); a 404 from
  the content endpoint (the file was trashed by someone else) also refreshes the list.

*Alternatives considered*: `html5: true` streaming (no decode memory, but a visible start delay and no reliable overlap
on iOS), and hand-written Web Audio (no dependency, but re-implements unlock, decoding and volume). `html5: true` is the
documented fallback if the cross-origin XHR fails in a browser (see Risks).

### D5. Deleting = trashing the drive file; the sound row follows by cascade

`POST /api/soundboard/sonidos/papelera { ids ≤ 100 }` serves single and bulk deletion. It keeps the ids the caller may
delete (author, or `sounds.moderate` = admin), moves their files to the trash with the existing `trashFileOps` in one
`db.batch`, and answers `{ trashed, skipped }` like `POST /api/items/trash`. Every soundboard read joins `files` with
`deleted_at IS NULL`, so a trashed sound disappears from the grid, favorites, packs and the calendar, and comes back if
the file is restored from Papelera. The daily purge already deletes the file, and `ON DELETE CASCADE` removes the sound,
its favorites and its pack memberships: no new cron step, and no code that hard-deletes data.

*Alternative considered*: a `deleted_at` on `sounds`. Rejected: two trash states to keep consistent, and the drive
already shows and restores the file.

### D6. Favorites are rows, preferences are the browser's

`sound_favorites(user_id, sound_id, created_at)` with PK `(user_id, sound_id)` and an index on `sound_id` for the
cascade. `PUT` / `DELETE /api/soundboard/sonidos/:id/favorito` are idempotent (`ON CONFLICT DO NOTHING`; delete of a
missing row is a 204). The list computes `isFavorite` with an `EXISTS` for the caller, so one person's favorites never
reach another. Volume stays in `localStorage`: each mixing computer has its own output, so syncing it would be wrong.

### D7. Packs mirror song collections

`sound_collections(id, name 1–60, created_by, timestamps)` and `sound_collection_items(collection_id, sound_id,
added_by, added_at)` (PK `(collection_id, sound_id)`, both FKs `ON DELETE CASCADE`, index on `sound_id`).
`server/utils/sound-collections.ts` follows `song-collections.ts`: list with `itemCount` by correlated subquery (trashed
sounds excluded) and the `soundIds` of each pack in the same statement (a pack holds at most 100 sounds); create,
rename, delete (author or `sounds.moderate`, `403 FORBIDDEN_COLLECTION_MESSAGE`-style); add and remove sounds (any
team member, as with songs). `GET /api/soundboard/packs` returns all packs (tens), so `?pack=<id>` filters in the
browser with no extra request. «Agregar a pack» on the selection bar opens a picker (existing packs or a new name).

### D8. The calendar link extends the existing material rows

`work_day_materials` gains `sound_collection_id` (FK cascade, partial unique index per day, plain index) and its CHECK
becomes `num_nonnulls(song_collection_id, youtube_playlist_id, folder_id, sound_collection_id) = 1`. `WORK_DAY_MATERIAL_TYPES`
gains `'sound_collection'`; `workDayInput` gains `soundCollectionIds` (default `[]`, so existing clients and tests keep
working; `WORK_DAY_MAX_MATERIALS` applies per type). In `work-day-materials.ts`, `materialCountSql` adds the pack
count, `existingMaterialQueries` / `missingMaterials` / `insertMaterialsQuery` handle the fourth list (a vanished pack is
the usual `409 material_unavailable`), and `dayMaterialQueries` adds two statements (packs with counts, packs' sound
names) to the same batch (8 → 10 reads). `WorkDayForm` gets a «Packs de sonidos» picker beside the others and
`WorkDayDetailDialog` lists them with a link to `/soundboard?pack=<id>`. Editing replaces material as today.

### D9. Page, components and routes

Route `/soundboard` (nav «Soundboard», icon `lucide:audio-lines`, roles `TEAM`; `AREA_BY_PATH` gets `/soundboard`),
dashboard layout. `app/pages/soundboard.vue` composes: a header with the title and subtitle on the left and `SoundGlobalBar` on the
right from `lg`. `SoundGlobalBar`'s root is an anchor (`contents` below `lg`; `lg:min-h-16 lg:w-[30rem]` from `lg`, so the
header keeps its space): from `lg`, a `useIntersectionObserver` on the anchor (root margin = the 4 rem top bar) pins the
bar `fixed` at `top: --app-header-h + 0.5rem`, `left: 50vw + --app-sidebar-w / 2` (centre of the content column) once the
anchor leaves the top. Below `lg` the bar is always `fixed` at `bottom: --mobile-bar-h + 0.5rem` (AppTopbar now publishes
its raw height as `--mobile-bar-h` and `--mobile-nav-h = --mobile-bar-h + var(--mobile-dock-h, 0px)`), and the bar
publishes its own height + 0.5 rem as `--mobile-dock-h` on `<html>`, so every existing consumer of `--mobile-nav-h`
(trays, selection bars, `<main>` padding) stacks above it without changes; it removes it from `lg` and on unmount. `SoundGlobalBar` is a compact bar with no visible title or subtitle
(region `aria-label` «Reproducción global»; the disabled toggle's reason is `sr-only`) that emits `upload` from its last
button, «Subir sonido», placed after a separator (icon only below `sm`, its text kept as `sr-only` accessible name)
(one Pause / Resume toggle, Stop, volume `range` with no visible label — `aria-label` «Volumen global» — and its
percentage in an `aria-hidden` bubble over the thumb, shown only while dragging (pointer) or with keyboard focus), `SoundCategoryChips` (horizontal scroll, `aria-pressed`), packs row,
`SoundGrid` → `SoundCard` (checkbox in a `size-11` label, star toggle 44 px, play button 44 px, progress), and
`SoundSelectionBar` on `ui/SelectionBar` with the standard bottom-stack class. `LazySoundUploadDialog`,
`LazySoundPackDialog` and the `ConfirmDialog` are behind `v-if`. The orange of the mockup is the theme's `primary`; the
icon tile of a card takes a tone from `categoryTone(name)` (a stable hash onto `primary | secondary | accent | info |
success`, never `warning` / `error`, so light-theme contrast and meaning hold) with a generic lucide icon. Forms use
zod schemas in `app/utils/form-schemas.ts` through `useFormSchema`, mirroring `shared/validation/soundboard.ts`; copy lives in
`app/utils/messages.ts`.

Performance: the page ships text-only cards (no images, no thumbnails), howler and the dialogs are lazy chunks, and the
SSR list avoids a client waterfall; `performance.spec.ts` gets a `/soundboard` case for the 250 KB budget and CLS.
Accessibility: every control has a visible name or `aria-label` with the sound's name, the playing card announces
through a polite live region («Reproduciendo Fanfarria»), focus rings and `prefers-reduced-motion` are respected, and
state is never colour alone.

### D10. Permissions

New action `sounds.moderate` (admin-only in the matrix, like `songs.moderate`) covers deleting another person's sound
and renaming / deleting another person's pack. Uploading, starring, creating packs and adding sounds to packs are
`editor` and above. Attaching a pack to a day stays `calendar.manage`.

## Risks / Trade-offs

- **Cross-origin XHR after the 302** (Howler's Web Audio loader) could be blocked by the bucket CORS in some
  browser → verify in dev with real audio at the start of the UI group; fallback `html5: true` per sound, or fetch the
  presigned URL first and give Howler the final URL.
- **Memory on phones** from decoded buffers → the 180 s preload budget, 5 MB / 30 s per sound, unload on leave.
- **First tap on a sound that is not preloaded** is delayed by the download → the card shows a spinner and the budget
  prefers favorites and the active pack, which is what live use needs.
- **Autoplay / audio unlock on iOS** → playback only starts from a tap; Howler resumes its context on the first gesture.
- **The Soundboard folder is a normal folder**: someone can rename, move or trash it → the registration check uses the
  current folder by `system_key`; sounds in a trashed folder disappear and return with it; a new upload creates a new
  folder. Moving the folder is harmless because sounds are found by `file_id`, not by path.
- **Free-text categories** can drift («Juego» vs «Juegos») → case/accent normalization and suggestions; no rename in
  this change (out of scope).
- **Client-reported duration** is not trusted for anything but the display and the card progress; the size cap and
  type are enforced by the server.
- **Constraint replacement in the migration** (`DROP CONSTRAINT` + new CHECK on `work_day_materials`) → it is a Drizzle
  migration applied by a person; the old CHECK is a subset of the new one, so existing rows stay valid.

## Migration Plan

1. `bun run db:generate` creates `0019_soundboard` (new tables, `folders.system_key`, `work_day_materials` column /
   indexes / replaced CHECK). Review the SQL; no data is rewritten or deleted.
2. **For a person**: `bun run db:migrate` (development), `bun run db:migrate:prod` (production, before the deploy).
   The test branch is migrated by `bun run test:e2e` itself.
3. Deploy the app. No storage change (`storage:setup` unchanged: `GET` is already allowed); no env variable.
4. Rollback: the feature is additive. Reverting the code leaves unused tables and a nullable column; the Soundboard
   folder and its audio remain normal drive content.
