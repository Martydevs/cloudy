# Proposal

## Why

When teachers showcase quizzes, games or activities, the multimedia team has to trigger sound effects (applause, correct /
incorrect, countdown, fanfare…) at the exact moment. Today the sounds are loose audio files in the drive: finding one,
previewing it and playing it takes several taps and a player per file. The team needs one page where every effect is a
button that plays instantly, grouped and searchable, and where a set of effects can be prepared in advance for a work day.

## What Changes

- **New page `/soundboard`** («Panel de sonidos», in the dashboard menu for every team member): sound effects arranged as a
  grid of cards grouped by category, inspired by `soundboard-mockup/Panel de sonidos con controles globales.png`.
- **Upload dialog** (opened with «Subir sonido»): select several audio files and edit each sound's name and category.
  Valid rows upload in order, with progress, results and retry shown per file. Each audio is stored in the drive as a
  normal file inside a «Soundboard» folder in the root. A sound lasts up to **2 hours** and weighs up to **250 MB**
  (audio files anywhere in the drive may now weigh up to 250 MB; every other type keeps 100 MB).
- **Long sounds** (over 30 s) are «largos»: their card shows a «Largo» badge and opens the player page instead of
  playing instantly (they are streamed, never decoded whole).
- **Sound page `/soundboard/<id>`**: every card has «Abrir reproductor», which opens a page with a streaming player
  (play / pause, −15 s / +15 s, seek, volume), the sound's details and the actions «Volver», «Descargar», «Agregar a un
  pack» and «Reproducir en segundo plano».
- **Background mini-player**: the page's playback survives navigation; a tray on every dashboard page shows the track
  with play / pause, progress, «Abrir» and «Cerrar». Only «Cerrar» or signing out stops it. Lock-screen / headset
  controls through the Media Session API.
- **Instant playback** with howler.js: each card plays / pauses its sound and shows progress while playing; sounds are
  preloaded so the first tap does not wait for a download.
- **Global controls**: Play (resume what was paused), Pause (freeze everything playing), Stop (silence and reset
  everything) and a global volume slider remembered per browser.
- **Categories and favorites**: the filter chips are «Todos», «Favoritos» (predefined, star icon) and the categories typed
  at upload time. Each person stars their own favorites; favorites follow the account to other devices.
- **Search and filters**: the grid is filtered by the top-bar page search («Esta página»), by the category chips and by
  favorites; the Global search panel also finds sounds and packs.
- **Selection and deletion**: card checkboxes and the shared selection bar delete one or many sounds. Deleting moves the
  audio to the drive trash, so it can be restored from Papelera.
- **Sound packs** («Packs»): any team member creates a custom pack of sounds, visible to the whole team and editable by
  its author or an admin; opening a pack shows only its sounds.
- **Calendar link**: admins attach sound packs to a work day (ordinary or special) like the existing material; the day's
  detail lists them and opens the pack in the soundboard.

### Out of scope

- Renaming or re-categorizing a sound after upload; reordering sounds in a pack.
- Per-sound volume, looping, hotkeys / MIDI pads, a real waveform (the card waveform is decorative), per-category icons.
- A global «play all favorites» action; recording audio in the browser; audio editing or trimming.
- Changing who can schedule work days (admins only) or the calendar's status / evidence rules.
- Syncing the volume or view options between devices.
- For the long-audio player: queues or playlists, playback speed, a real waveform, and playback that outlives the tab or
  the app (no service worker, no native app).

### New dependency (AGENTS.md principle II)

`howler` 2.2.4 (about 10 KB gzip), requested by the team for the playback mechanism. It is loaded with a dynamic
`import()` only in the browser, so the 250 KB per-route budget holds. Alternative considered: hand-written Web Audio /
`<audio>` code; rejected because the team asked for howler.js and it already solves unlocking audio on iOS, buffer
decoding and a global volume. No new external service, bucket or prefix: audio travels through the existing drive upload
flow and presigned downloads.

## Capabilities

### New Capabilities

- `soundboard`: the sound-effects page, its upload and delete flows, playback and global controls, categories,
  favorites, search, and sound packs.

### Modified Capabilities

- `work-calendar`: sound packs become a fourth kind of material that admins attach to a work day. The capability comes
  from the changes `calendario-dias-de-trabajo`, `calendario-estado-editores` and `calendario-evidencia-de-turnos`, not
  archived yet (`openspec/specs/` is empty), so the new requirement is carried as `ADDED`.

## Impact

- **Database**: migration `0019` (additive except for one constraint replacement): tables `sounds`, `sound_favorites`,
  `sound_collections`, `sound_collection_items`; `folders.system_key`; `work_day_materials.sound_collection_id` and its
  one-reference CHECK now counting four columns. Migration `0020` replaces the CHECK `sounds_duration` (1 … 30 000 →
  1 … 7 200 000 ms; the old range is a subset, no row changes). Applying them to dev / prod is for a person.
- **Long-audio player**: no new dependency, env variable or storage setting. `shared/constants/files.ts`
  (`MAX_AUDIO_FILE_SIZE`, `maxFileSizeFor`), `shared/validation/files.ts`, `GET /api/files/:id/content?stream=1`,
  `GET /api/soundboard/sonidos/:id`, `useLongPlayer`, `useSoundDetail`, `app/pages/soundboard/[id].vue`
  (`soundboard.vue` moves to `soundboard/index.vue`), `SoundMiniPlayer` in `AppShell`, and the four selection bars and
  `<main>` padding that stack above the new tray (`--audio-tray-h`).
- **Shared**: `shared/constants/soundboard.ts`, `shared/validation/soundboard.ts`, `shared/permissions.ts`
  (`sounds.moderate`), `shared/constants/calendar.ts` and `shared/validation/calendar.ts` (material type, ids),
  `shared/types/api.ts`.
- **Server**: `server/utils/sounds.ts`, `server/utils/sound-collections.ts`, `server/utils/work-day-materials.ts`,
  `server/utils/work-days.ts`; endpoints under `server/api/soundboard/**`; the work-day create / update / detail
  endpoints accept and return packs.
- **App**: `app/pages/soundboard.vue`, `app/components/soundboard/**`, composables (`useSounds`, `useSoundPlayer`,
  `useSoundCollections`), `app/utils/sound-engine.ts` (the only importer of howler), `app/utils/navigation.ts`,
  `app/utils/search-areas.ts` / `search-sources.ts`, `app/utils/messages.ts`, `WorkDayForm.vue`,
  `WorkDayDetailDialog.vue`.
- **Tests and docs**: unit, component and e2e specs (new `soundboard.spec.ts`, audio fixture), `architecture.spec.ts`
  rules, and an AGENTS.md «Soundboard» entry in Known gotchas.
