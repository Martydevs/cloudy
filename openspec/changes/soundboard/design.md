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

- Effects that survive leaving the page: leaving `/soundboard` stops every howler sound. Only the long-audio player
  (D12, D13) keeps playing across pages, and only one track at a time.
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

The lazy dialog appends files from each selection into a grid of cards (1 column on phones, 2 from `sm`, 3 from `lg`, in
a box up to `max-w-5xl`; the category help is shown once above the grid so the cards stay short). A stable row key keeps its Regle form, derived
name, category suggestions, file validation, progress and result associated with the selected file. File metadata is
read in the browser from an object URL, at most three files at a time (each read opens an `<audio>`), and a batch holds
at most 20 files: extra files from a selection are left out with a notice. Both bounds protect a phone's memory and the
dialog's DOM. A row with invalid metadata stays visible with its error and can be removed.
On submit the dialog processes eligible rows in list order, up to three at a time (like the drive's upload queue), and
registers them one at a time: `registerSound` reads the sound count and the existing categories before inserting, so two
registrations at once could pass 300 or store «juegos» next to «Juegos». A slot frees once its row is registered (a
short request), so the batch knows the board is full before it starts another upload. One `POST /api/soundboard/carpeta`
per send is shared by its rows. Each row (1) validates its name, category, format, 250 MB and 2 h limits (D14), (2) gets the
send's folder, (3) uploads through the existing path
(`/api/uploads` → PUT → `complete`, `source: 'soundboard'` in the `file.upload` activity), then (4)
`POST /api/soundboard/sonidos { fileId, name, category, durationMs }`. Step 4 checks in one statement that the file is
ready, `category = 'audio'`, in the current Soundboard folder, uploaded by the caller, `size_bytes ≤ SOUND_MAX_BYTES`, not already
a sound, and that the team has fewer than 300 sounds; anything else is `409 sound_invalid` / `409 soundboard_full` and
**the audio is trashed by the dialog** so no stray file remains. Other registration failures retain the file id on its
row for a registration-only retry. Removing the row or closing the dialog discards any retained unregistered audio.
An incomplete upload releases its ticket. A successful registration toasts and marks its row completed; the page gets
the new sounds of a send **together** when the send ends (one list update and one refetch, not one per sound). If every
row is then saved the dialog closes; otherwise it stays open with each result. Subsequent submissions skip completed
rows. While a row is read, uploaded or saved, a circular indicator sits at the bottom right of its card (the upload one
shows the percentage). Requests and failures remain local to a
row, so validation or upload failure never aborts the remaining rows. The one exception is `409 soundboard_full`: every
later row would be uploaded only to be refused and trashed, so the dialog stops the batch, leaves the remaining rows
untouched and says why.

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
- **Long sounds never use howler**: a sound over `SOUND_INSTANT_MAX_MS` (30 s) is skipped by `preload` and ignored by
  `toggle`; its card opens the player page (D11), which streams it (D12). Decoding a 2 h file into Web Audio would
  take about 1.3 GB of memory.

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
dashboard layout, plus `/soundboard/<sound id>` (D11; `searchAreaFor` already treats it as «find in page»).
`app/pages/soundboard/index.vue` (moved from `soundboard.vue`) composes: a header with the title and subtitle on the left and `SoundGlobalBar` on the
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

### D11. Sound page and its API

`/soundboard/<id>` uses the sound's UUID as slug (no new column). `app/pages/soundboard/[id].vue` (dashboard layout,
roles editor / admin) reads `GET /api/soundboard/sonidos/:id` (`useSoundDetail`, `useApiFetch` key
`soundboard-sound-<id>`, SSR). The endpoint (editor+) answers `SoundDetail` = `Sound` + `sizeBytes`, `mimeType`,
`fileName`, from `getSound(id, userId)` in `server/utils/sounds.ts` (one query, visible file join); a missing or
trashed sound is 404 `soundNotFound`. A non-UUID id never reaches the API: the page shows the same not-found state
(«Volver al soundboard») instead of Nuxt's error page. Four states: skeleton, error + retry, not found, content.

Layout, mobile first: back link and title → player card (big play / pause, −15 s / +15 s, seek `range` named «Posición»
with `aria-valuetext` «0:12:30 de 1:45:00», elapsed / total, volume) → details (category, duration `h:mm:ss`, format,
size, uploader, upload date) → «Acciones»: **Volver** (`/soundboard`), **Descargar** (plain link to
`/api/files/:fileId/content?download=1`), **Agregar a un pack** (`LazySoundPackDialog` with `soundIds: [id]`) and
**Reproducir en segundo plano** (starts or keeps playback, toasts and navigates to `/soundboard`, where the tray shows).
While another track is loaded, the page's controls other than Play are disabled until this sound is played.

Cards get an icon link «Abrir reproductor de <name>» (`lucide:headphones`, 44 px). Cards of long sounds (over
`SOUND_INSTANT_MAX_MS`) show «Largo», no waveform, and their main button is the same link.

### D12. Streaming engine: one audio element for the whole app

`useLongPlayer` keeps the track (`id`, `fileId`, name, category, `durationMs`) next to the engine, in the module
singleton: it is only written in the browser (the server always sees «nothing loaded»), and Media Session handlers and
sign-out reach it without a Nuxt context. The engine is created on first use in the browser and dropped by `close()`: one detached `new Audio()` and a **detached
`effectScope(true)`** that runs VueUse `useMediaControls` (reactive `currentTime`, `duration`, `playing`, `waiting`,
`ended`) and an `error` listener. Because the scope belongs to no component, playback outlives page and layout
changes (dashboard ↔ calendar remount `AppShell`). Actions call the element directly (`play()` inside the click keeps the
user gesture for iOS). No howler. The total shown is the stored `durationMs` until the element reports a finite
`duration` (VBR files). The long track's volume is its own (`useLocalStorage('soundboard-player-volume', 1,
{ initOnMounted: true })`); the effects bar's pause, stop and volume never touch it.

The source is `GET /api/files/:fileId/content?stream=1`: the same guard and 302, but the presigned URL lives 3 h
(`STREAM_URL_TTL_S` = 10 800) and the redirect is `no-store`, because the browser keeps the redirected URL for later
`Range` requests and a recovery must get a fresh one. **Recovery**: on the first `error` of an opening the engine
reloads the source, restores the position and resumes if it was playing; a second error shows the error state with
«Reintentar» (which resets the counter). Media Session: metadata (sound name, «Cloudy», category) and play / pause /
±15 s / seek-to handlers, cleared on close. Signing out calls `close()`.

*Alternatives considered*: howler `html5: true` (one more abstraction over the same element and no gain), and an
`<audio>` inside `AppShell` (unmounted when the layout changes, which would cut playback).

### D13. Mini-player tray and the bottom stack

`SoundMiniPlayer` (lazy, `LazySoundMiniPlayer v-if` in `AppShell`) shows while a track is loaded and that track's full
player is not on screen (D15: `SoundLongPlayer` reports it; the route alone is not enough): name (link to its page), progress, time, play / pause, «Abrir» and «Cerrar» (stops, unloads and
clears). It is the top tray of the stack: below `lg`
`bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+0.5rem)]`; from `lg`
`bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+1rem)] right-4 w-96`. It publishes `--audio-tray-h`
(height + gap, like the other trays); the four selection bars add it to their below-`lg` literal and `AppShell` adds it
to `<main>`'s padding. From `lg` the selection bars already sit beside the trays.

### D14. Limits

`MAX_AUDIO_FILE_SIZE` = 250 MB (262 144 000 B) applies to audio files in the whole drive through `maxFileSizeFor(ext)`
in `checkUploadFile` and `uploadInput` (one rule at the upload ticket; the 413 message names the right cap). Every other
type keeps `MAX_FILE_SIZE` (100 MB), which YouTube and prayer imports keep using. `SOUND_MAX_BYTES` = 250 MB,
`SOUND_MAX_DURATION_MS` = 7 200 000 (2 h, measured by the browser, enforced by `soundInput`), `SOUND_INSTANT_MAX_MS` =
30 000. The CHECK `sounds_duration` moves to 1 … 7 200 000 in migration `0020` (the only schema change).
`formatSoundTime` renders `h:mm:ss` from one hour up; `formatSoundProgress` gives the elapsed time the total's format.

### D15. Corrections after the frontend review (2026-12-08)

The review in `SOUNDBOARD-FRONTEND-REVIEW.md` was a source review. Each decision below came from one of its findings;
«browser» means what was observed in Chromium (see group 9 in `tasks.md`).

- **Cold effects load explicitly.** With `preload: false` howler queues `play()` and never calls `load()`
  (`howler.core.js`, `play`), so a sound outside the preload budget stayed on «Cargando» for ever (reproduced in the
  browser: zero requests for its audio). `sound-engine.ts` now keeps the pending play itself (`wanted`): `play()` on an
  unloaded `Howl` calls `load()` once (howler's `load()` has no «already loading» guard) and plays on `onload`;
  `stop()` before the load ends only clears `wanted`. howler's own queue is not used: a queued `stop` runs after the
  queued `play`, so the sound would start for an instant and be announced.
- **A lost registration response is not a failed registration.** Two server rules replace the browser's blind
  `DELETE /api/files/:id`: (1) `registerSound` is **idempotent for the caller**: when the insert writes nothing and the
  caller already owns a visible sound for that file, it answers with that sound (before counting the 300 limit); (2)
  `POST /api/soundboard/sonidos/descartar { fileId }` (`discardSoundUpload`) trashes the file **only if** the caller
  uploaded it and no sound uses it, in one statement with the `file.trash` activity, and answers
  `{ discarded, registered }`. Every cleanup of the dialog (row removed, dialog closed, page left, `sound_invalid`,
  `soundboard_full`) goes through (2); when it answers `registered`, the browser says so and refetches the list
  (`refreshNuxtData(SOUNDS_KEY)`, which also works after the dialog is gone). Uploads stay direct to storage and
  registrations stay one at a time.
  *Alternative considered*: reconcile in the browser by reading the list before deleting. Rejected: it leaves the
  read-then-delete race in the client and needs the 300-row list for one file.
- **Stopping a send releases every wait.** A send has one `SubmitControl` (`halted()` = cancelled, page left or board
  full; `signal` resolves when any of them happens). A row waiting for its audio to be read races that signal; `halted()`
  is checked again after the folder and after the ticket, so no PUT starts on a stopped send and an unused reservation
  is released. A PUT already in progress is only aborted by cancel or leaving (a full board lets it finish: the server
  decides). Queued duration reads skip rows that were removed and running ones are aborted (`AbortSignal` in
  `measureAudioDuration`). A file that turns out unreadable during a send is a **file** error (focus target
  `file-error`), not a field error.
- **Long player.** Every `load()` and `start()` takes a new attempt number and the `catch` of a `play()` promise only
  acts on the current attempt. `pendingSeek` survives a failed load: recovery and «Reintentar» resume from it
  (`resumePoint`) instead of the element's clock, which a new load has already reset (reproduced in the browser: the
  retry restarted at 0:00). Until `loadedmetadata` of the current source, the duration is the stored one and a seek
  only moves `pendingSeek` (the previous track's duration no longer caps the new one). `playing` is the engine's own
  flag (true on the element's `playing` event), not `useMediaControls`' one, which is already true on `play`: «Sonando»
  and the background confirmation need real playback.
- **The mini-player hides for the full player, not for the URL.** `SoundLongPlayer` registers its sound id while
  mounted (`fullPlayerId` in `useLongPlayer`); `AppShell` shows the tray unless that id is the track's. A detail page
  that answers 404 or 500 renders no player, so the tray stays.
- **«Reproducir en segundo plano»** still calls `play()` inside the click, then waits for the track's status to leave
  `loading`: `playing` → toast and navigate; anything else → stay, with an error toast.
- **Selections over 100.** The board holds 300 sounds and the API takes 100 ids: `useSounds().trash` sends batches of
  `SOUND_TRASH_MAX` after one confirmation and sums the result (a failed batch keeps what was trashed and leaves the
  rest selected); `SoundPackDialog` explains the limit and disables its actions instead of sending an oversized list.
- **Favorites are written one at a time per sound** (module map of the last intent; the write in flight sends the next
  one if the intent changed).
- **Grid progress.** Measured in a production build with 300 cards and one effect playing: the main thread was busy
  2009 ms of a 4000 ms window (110 ms idle), and with the CPU throttled 4× the page dropped to 55 frames in 4 s. Two
  causes: `SoundGrid` read `positionOf(id)` for every card, so each frame re-rendered the whole grid; and daisyUI's
  `transition: inline-size .3s` on the progress value, restarted by every 1 % step, animated layout on every frame.
  Now the grid passes `positionOf` and only an active card reads it (its render depends on the whole second and the
  whole percent it shows), and the card's `<progress>` has no width transition.
- **Selection bar of Peticiones**: `lg:right-[26rem]` like the other bars (it used `lg:right-4` and its buttons sat
  under the tray at 1024 and 1280 px: reproduced in the browser).
- **Mini-player error**: its own wrapping line plus a visible «Reintentar» button.

## Risks / Trade-offs

- **Discard racing a registration still in flight**: if the browser gives up on a registration that the server is still
  executing and the member abandons the row in that instant, the discard can read «no sound» just before the insert
  commits. The file is then in the trash with a sound row: the sound is hidden and comes back by restoring the file from
  Papelera (nothing is lost). Closing this needs a transaction that locks the file row, which `neon-http` does not
  offer in one statement; accepted.

- **Cross-origin XHR after the 302** (Howler's Web Audio loader) could be blocked by the bucket CORS in some
  browser → verify in dev with real audio at the start of the UI group; fallback `html5: true` per sound, or fetch the
  presigned URL first and give Howler the final URL.
- **Memory on phones** from decoded buffers → the 180 s preload budget, howler only for sounds ≤ 30 s, unload on leave.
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
  migration applied by a person; the old CHECK is a subset of the new one, so existing rows stay valid. The same holds
  for `sounds_duration` in `0020`.
- **Seeking needs `Range`** support from Neon Object Storage (206) → verified in the browser against the real bucket;
  without it the player streams without seek and the spec is amended before shipping.
- **Presigned URL expiry** during a long session → 3 h TTL covers a 2 h sound; past that, the automatic recovery fetches
  a new URL once per opening.
- **Audio after a session ends** elsewhere (cookie expiry) keeps playing until the tray is closed → accepted; sign-out
  from the app closes it.
- **Memory on phones** → the long track is streamed by the browser, never decoded whole; howler never loads long sounds.
- **Upload ticket** (presigned PUT, 10 min) for a 250 MB file on a slow network → the PUT starts within the 10 minutes,
  which is all the signature checks.

## Migration Plan

1. `bun run db:generate` creates `0019_soundboard` (new tables, `folders.system_key`, `work_day_materials` column /
   indexes / replaced CHECK). Review the SQL; no data is rewritten or deleted.
2. **For a person**: `bun run db:migrate` (development), `bun run db:migrate:prod` (production, before the deploy).
   The test branch is migrated by `bun run test:e2e` itself.
3. Deploy the app. No storage change (`storage:setup` unchanged: `GET` is already allowed); no env variable.
4. `0020_sounds_duration` (long-audio player) replaces the CHECK `sounds_duration`; **for a person** on development and
   production like `0019`.
5. Rollback: the feature is additive. Reverting the code leaves unused tables and a nullable column; the Soundboard
   folder and its audio remain normal drive content.
