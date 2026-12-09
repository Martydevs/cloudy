# Design

## Context

See `proposal.md` (Why, What Changes) and `specs/youtube-soundboard-import/spec.md` for the behavior. Two flows
already exist and this change composes them without touching the server:

- **«Guardar en el drive»** (`app/composables/useYoutubeDriveImport.ts`): creates a `cloudy-api` job through
  `/api/youtube/jobs`, polls it, downloads the signed `downloadUrl` in the browser with a 100 MB cap
  (`MAX_FILE_SIZE`) and a stall watchdog (`YOUTUBE_IMPORT_STALL_MS`), releases the job, uploads to the **drive root**
  and calls `complete` with `source: { videoId, format }`. State lives in `useState('youtube-drive-imports')`,
  `AbortController`s in a module map, and a `pump` runs one import at a time. Progress is shown in `YoutubeVideoMeta`
  and `YoutubeDownloadTray`.
- **«Subir sonido»** (`app/composables/useSoundBatchUpload.ts`): measures with `measureAudioDuration`, checks
  `soundFileProblem`, gets the folder from `POST /api/soundboard/carpeta`, uploads with `withThumbnail: false`,
  registers with `POST /api/soundboard/sonidos` (idempotent for the caller), and abandons through
  `POST /api/soundboard/sonidos/descartar`, which trashes the file only if no sound uses it and answers
  `{ discarded, registered }`.

Server facts this design relies on (verified in code): `registerSound` checks the file is ready, `audio`, in the
current Soundboard folder and uploaded by the caller; it does **not** look at the `complete` source.
`complete.post.ts` accepts either `'soundboard'` or a YouTube `{ videoId, format }` source.

## Goals / Non-Goals

**Goals:**
- Reuse the YouTube transfer code instead of copying it, without changing the drive import's behavior.
- Reuse the Soundboard's registration and discard semantics exactly, including the lost-response rule.
- Zero server, schema or dependency changes; nothing new in the route's initial JS beyond a button and a composable.

**Non-Goals:**
- Merging the drive and soundboard imports into one generic "import target" abstraction.
- Persisting imports across a reload.

## Decisions

### D1. Extract the transfer steps into a shared browser utility
Move `withSignal`, `watchdog`, `prepare` (create job + poll), `download` (signed fetch with 100 MB cap and stall) and
job release from `useYoutubeDriveImport.ts` into `app/utils/youtube-transfer.ts`, parameterized by a progress callback
and an error-text table. `useYoutubeDriveImport` keeps its public API and copy, so its tests and e2e must pass
unchanged.
*Alternative*: add a `target: 'drive' | 'soundboard'` option to `useYoutubeDriveImport`. Rejected: the soundboard flow
has extra stages (measure, register), a different retry model (registration-only) and different cleanup (discard,
not `DELETE /api/uploads`), which would interleave two state machines in one composable. *Alternative*: copy the
code. Rejected by principle II (one source for timeouts, stall and job cleanup).

### D2. A separate composable with its own state and queue
`useYoutubeSoundboardImport()` owns `useState('youtube-soundboard-imports')` keyed by `videoId`
(`{ videoId, title, name, category, stage, progress, message, soundId, retry: 'all' | 'register' | null }`), with
stages `queued | preparing | downloading | measuring | uploading | saving | done | error`. Non-serializable data
lives in module maps: `AbortController` per video and the uploaded `fileId` + `durationMs` awaiting registration.
`start` refuses a second active import of the same video (spec "Only one import per video"). Its `pump` runs one
import at a time, driven by the state like the drive import's. The two queues are independent, so at most one drive
and one soundboard file (each ≤ 100 MB) are buffered at once.
*Alternative*: share the drive queue. Rejected: a soundboard import would wait behind a batch of drive videos the
person did not relate to it.

### D3. Upload into the Soundboard folder with the YouTube source tag
The upload calls `POST /api/soundboard/carpeta` for the folder, then `POST /api/uploads` with
`{ folderId, name: sanitizeFileName(`${name}.mp3`), size, mimeType: 'audio/mpeg', withThumbnail: false }`, the
presigned PUT with the stall watchdog, and `complete` with `source: { videoId, format: 'mp3' }` so the activity says
the audio came from YouTube. Registration does not depend on the source. A failure before `complete` succeeds
releases the reservation with `DELETE /api/uploads/:id` (as both flows do today).
*Alternative*: `source: 'soundboard'`. Rejected: loses the video origin in Actividad; the folder already says where
it lives.

### D4. Measure before upload, check with the shared rule
After the download, wrap the blob in a `File` and call `measureAudioDuration`. `null` → unreadable;
otherwise `soundFileProblem({ name, size }, durationMs)` decides (`duration`, `instantSize`; `type`/`size` cannot
trigger for a ≤ 100 MB MP3 but stay checked). The 100 MB cap is enforced during download as today, before any
measuring. Errors reuse `SOUND_FILE_PROBLEM_MESSAGES` and `SOUNDBOARD_MESSAGES.fileUnreadable`.

### D5. Registration and abandonment mirror `useSoundBatchUpload`
`register` posts `{ fileId, name, category, durationMs }`. Success clears the pending `fileId` and stores `soundId`.
A coded refusal (`sound_invalid`, `soundboard_full`) discards immediately and sets `retry: 'all'`. A code-less failure
(network, timeout, 5xx) keeps the `fileId` and sets `retry: 'register'`; «Reintentar» then calls only `register`
(idempotent server-side). «Descartar» on such an import calls the discard endpoint; on `registered: true` it toasts
`messages.soundboard.uploadDialog.keptAfterAll(name)` with a link to `/soundboard` and refreshes `SOUNDS_KEY` (a no-op
when that list is not loaded). Cancel is refused in `saving`. The browser never calls `DELETE /api/files/:id`.
The small discard/register helpers are not extracted from `useSoundBatchUpload` (they are a few lines each and tied
to its row state); both callers use the same endpoints and copy.

### D6. Dialog fetches categories and the count once per opening
`YoutubeSoundboardDialog` (lazy, behind `v-if`) fetches `GET /api/soundboard/sonidos` with `useApi()` once per
opening (never the page's `useFetch` key `soundboard-sounds`, which pickers and the Soundboard page own), derives
the sorted unique categories for a `<datalist>` as `useSounds().categories` does, and uses the length to warn when the
board already has `SOUND_MAX_COUNT`. If the fetch fails, suggestions and the pre-check are skipped; the server stays
the authority. The form uses `useFormSchema(soundUploadSchema)` (same zod schema as «Subir sonido», AGENTS IV).
With an active import for the video, the dialog renders its progress/result instead of the form.

### D7. Visibility across navigation
`YoutubeVideoMeta` shows the import's status line (like the drive one). `YoutubeDownloadTray` gets a «Mover a
soundboard» section (cancel / retry / discard / «Abrir en el soundboard»), and `AppShell` mounts the tray and its
padding while `downloads.active || drive.hasImports || soundboard.hasImports`. A `beforeunload` listener is active
only while some soundboard import is in `preparing…saving`. Session changes reuse `$api`'s existing 401/403 handling;
an import whose request returns 401/403 ends with `messages.common.sessionChanged`.

### D8. Copy
New entries under `messages.youtube.soundboard` (action «Mover a soundboard», stages «Preparando el audio…»,
«Descargando del servicio…», «Revisando el audio…», «Subiendo al soundboard…», «Guardando el sonido…», done
«“<name>” ya está en el soundboard», link «Abrir en el soundboard», cancel/retry/discard, «Se subió el audio, pero no
pudimos guardarlo en el panel…», queue «En cola», full-board notice reusing `SOUNDBOARD_MESSAGES.soundboardFull`,
and the note «El video sigue en YouTube: se guarda una copia de su audio en el soundboard.»). Transfer errors reuse
`messages.youtube.drive` texts where the wording is neutral (stalled, timeout, job failed) and a soundboard-specific
`tooLarge` («El audio pesa … y se pueden importar hasta 100 MB.»).

### Performance budget
The only eager additions to `/youtube/<id>` are the button, the status line and the composable (no new imports
beyond existing utilities). The dialog is `LazyYoutubeSoundboardDialog` behind `v-if`, and `measureAudioDuration` is
already a tiny util. The tray is already lazy. Check the route stays under 250 KB gzip with `bun run analyze`.

## Risks / Trade-offs

- [The e2e stub's `stub-audio.mp3` may not be decodable by Chromium] → verify it in the first e2e task; if not,
  serve `test/fixtures/files/audio.mp3` for `mp3` jobs and add a scenario id for a long audio (`audio-largo.mp3`) and
  one for an unreadable file.
- [Reload during an import leaves an uploaded-but-unregistered MP3 in the «Soundboard» folder] → `beforeunload`
  confirmation; the file is a visible normal drive file the team can trash. Accepted (same as an abandoned tab in
  «Subir sonido»).
- [Refactor of the drive import could regress it] → D1 keeps its public API; its unit, component and e2e tests run
  unchanged before the new composable is added.
- [Two files of up to 100 MB in memory (one drive, one soundboard) on a phone] → accepted; each queue is one at a
  time and YouTube videos are capped at 30 min, so MP3s are typically a few MB.
- [Category suggestions may be stale if someone adds one meanwhile] → server `resolveCategory` reuses the stored
  spelling at registration.

## Migration Plan

No migration, no env var, no deploy step beyond the normal one. Rollback = revert the commit.
