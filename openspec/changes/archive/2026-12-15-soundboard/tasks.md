# Tasks

## 1. Data and shared rules

- [x] 1.1 `server/db/schema.ts`: `sounds`, `sound_favorites`, `sound_collections`, `sound_collection_items`,
      `folders.system_key` (+ partial unique index), `work_day_materials.sound_collection_id` (FK cascade, per-day
      partial unique index, index) and the CHECK over four columns; `bun run db:generate` creates `0019_soundboard`.
      Verify: the generated SQL is additive except the CHECK replacement and `bun run typecheck` passes.
- [x] 1.2 `shared/constants/soundboard.ts` (limits: name 60, category 40, 5 MB, 30 s, 300 sounds, 100 per pack, 180 s
      preload budget, volume default) and `shared/validation/soundboard.ts` (`soundInput`, `soundTrashInput`,
      `soundPackInput`, `normalizeCategory`, `categoryKey`, `categoryTone`, `waveformBars`, `formatSoundTime`).
      Verify: `test/unit/validation-soundboard.spec.ts` covers limits, accent/case-insensitive category match, stable tone
      and waveform, time formatting.
- [x] 1.3 `shared/permissions.ts`: action `sounds.moderate` (admin-only); `shared/types/api.ts`: `Sound`, `SoundPack`,
      `SoundTrashResult`, `WorkDayMaterial` gains `'sound_collection'`; `shared/constants/calendar.ts` and
      `shared/validation/calendar.ts`: material type and `soundCollectionIds` (default `[]`).
      Verify: `permissions.spec.ts` and `validation-calendar.spec.ts` updated and green.
- [ ] 1.4 **For a person**: `bun run db:migrate` (development) before the browser checks; `bun run db:migrate:prod`
      (production) before the deploy. The test branch is migrated by `bun run test:e2e` itself.
      Development: applied (checked 2026-12-04: table `sounds` exists, 21 migrations recorded). Production: still pending.
- [x] 1.5 Verification: `bun run typecheck`, `bun run test:unit`.

## 2. Server

- [x] 2.1 `server/utils/sounds.ts`: `ensureSoundboardFolder`, `listSounds(userId)` (files not in the trash, `isFavorite`
      by `EXISTS`), `registerSound` (one-statement checks of D2, category reuse, 300 cap), `trashSounds` (author or
      `sounds.moderate`, `trashFileOps`, `{ trashed, skipped }`), `setFavorite` / `clearFavorite`.
      Verify: `test/unit/api-soundboard.spec.ts` covers 409 `sound_invalid`, 409 `soundboard_full`, 403, skipped ids,
      idempotent favorites, trashed sounds hidden.
- [x] 2.2 `server/utils/sound-collections.ts`: list with `itemCount` + `soundIds`, create, rename, delete, add and
      remove sounds (author or `sounds.moderate`; trashed sounds excluded from counts).
      Verify: `api-soundboard.spec.ts` covers permissions, counts and cascade expectations.
- [x] 2.3 Endpoints under `server/api/soundboard/`: `carpeta.post`, `sonidos.get` / `.post`, `sonidos/papelera.post`,
      `sonidos/[id]/favorito.put` / `.delete`, `packs.get` / `.post`, `packs/[id].patch` / `.delete`,
      `packs/[id]/sonidos.post`, `packs/[id]/sonidos/[soundId].delete`; each with `readValid` and the role guard; uploads
      tag `file.upload` with `source: 'soundboard'` (no new enum value).
      Verify: `endpoint-guards.spec.ts` lists every route (no session, wrong role, author vs admin).
- [x] 2.4 `server/utils/work-day-materials.ts` and `work-days.ts`: fourth material list in count, existence check,
      insert, and the detail batch (8 → 10 reads); create / update / detail endpoints accept and return packs.
      Verify: `api-calendario.spec.ts` covers attach, 409 for a vanished pack, cascade on pack delete, trashed sounds
      not listed or counted.
- [x] 2.5 `architecture.spec.ts`: SQL of `sounds` / `sound_collections` only in their utils, endpoints under
      `server/api/soundboard/` do not touch drizzle. Verify: the spec passes.
- [x] 2.6 Verification: `bun run typecheck`, `bun run test:unit`.

## 3. Playback engine

- [x] 3.1 Add `howler` 2.2.4 (+ `@types/howler`) with `bun add`; `app/utils/sound-engine.ts` as the only importer
      (dynamic `import()`), with `architecture.spec.ts` enforcing it.
      Verify: `bun run build` passes and the spec fails if another file imports `howler`.
- [x] 3.2 `app/composables/useSoundPlayer.ts`: load with budget and unload, play / pause per sound, progress loop only
      while playing, `pauseAll` / `resumeAll` / `stopAll`, global volume in `useLocalStorage` (`initOnMounted`),
      `error` and retry, stop and unload on unmount.
      Verify: `test/nuxt/useSoundPlayer.spec.ts` with a mocked howler covers overlap, global pause / resume / stop,
      «nothing to play», volume persistence, error and retry, unload on unmount.
- [x] 3.3 Verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`.

## 4. Soundboard page

- [x] 4.1 `app/utils/navigation.ts` item, `search-areas.ts` (`soundboard` area, `/soundboard`) and `search-sources.ts`
      source; `app/utils/messages.ts` copy (toasts, errors, empty states, ARIA names).
      Verify: `search-areas.spec.ts` / `navigation` specs updated and green.
- [x] 4.2 `useSounds` (list via `useFetch`, optimistic star and delete through `useState`, filters from `?buscar=` /
      `?pack=` / chip, `usePageSearch`, `matchesText`) and the page `app/pages/soundboard.vue` with the four states.
      Verify: `test/nuxt/pages-soundboard.spec.ts` covers loading, empty, error + retry, grouped content, filters.
- [x] 4.3 Components in `app/components/soundboard/`: `SoundGlobalBar`, `SoundCategoryChips`, `SoundGrid`, `SoundCard`
      (checkbox, star, play, progress, error), `SoundSelectionBar`. Mobile first, 44 px targets, daisyUI tokens only,
      polite live region, reduced motion.
      Verify: `test/nuxt/SoundCard.spec.ts`, `SoundGlobalBar.spec.ts`, `SoundCategoryChips.spec.ts` (roles, `aria-pressed`,
      names, playing state not by colour alone).
- [x] 4.4 `LazySoundUploadDialog` (name, category combobox with suggestions, file picker, duration read, limits, upload
      then register, retry without re-upload, discard on cancel) with its zod schema in `app/utils/form-schemas.ts`.
      Verify: `test/nuxt/SoundUploadDialog.spec.ts` and `form-schemas.spec.ts` (client and server rules agree).
- [x] 4.5 Delete flow: selection (pruned on filter change), `ConfirmDialog`, toast, skipped message.
      Verify: component test of selection + deletion, including a skipped sound.
- [x] 4.6 Verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, then browser verification with
      `bun run dev` (development data only): real audio from a small file proves the cross-origin load (fallback per
      Risks if not), play / pause / overlap / global controls, upload, favorites, search, delete and restore, at 360 px and
      ≥ 1280 px, dark and light themes, keyboard focus and console errors.
      Done 2026-12-04 with playwright-core (agent-browser is not installed) on dev data, admin account: three real audios
      (MP3 and WAV, 12 s) uploaded; howler loads them through the 302 to the bucket (no fallback needed); overlap,
      global pause / resume / stop, favorites and volume after a reload, accent-free search, chips, delete and restore from
      Papelera, 30 s limit, keyboard (Tab, Enter plays and pauses, visible ring), 360 px and 1366 px in both themes, no
      console errors. Fixed on the way, with regression tests: the favorite star was only coloured, not filled
      (`@nuxt/icon` CSS mode; now `mode="svg"` + `[&_path]:fill-current`); the volume slider was 27 px tall (now 44 px,
      own row on phones); the «Categoría: existentes» group name moved to `messages.ts` as «Categorías existentes».

## 5. Packs and calendar link

- [x] 5.1 `useSoundPacks` and `LazySoundPackDialog` («Agregar a pack»: existing or new), packs row, `?pack=<id>`
      filter with a way back, rename / delete for author or admin.
      Verify: component tests for create from selection, open, permissions UI.
- [x] 5.2 `WorkDayForm.vue`: «Packs de sonidos» picker; `WorkDayDetailDialog.vue`: list of packs with sound names and
      the «Abrir en el soundboard» link; counts include packs; `useWorkCalendar` cache refreshed.
      Verify: `WorkDayForm.spec.ts`, `WorkDayDetailDialog.spec.ts`, `calendar-components.spec.ts` updated and green.
- [x] 5.3 Verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, then browser verification
      (create a pack, attach it to an ordinary and a special day as admin, open it as an editor, delete the pack), at
      360 px and ≥ 1280 px, both themes, keyboard, console.
      Done 2026-12-04 as admin: pack created from a selection, `?pack=` view with author actions, attached to a special
      day, detail lists it and «Abrir en el soundboard» opens it. The four material tabs wrapped 3 + 1 at 360 px: now a
      2 × 2 grid on phones, one row from `sm`. Not done in the browser, covered by `soundboard.spec.ts` instead: opening
      the pack as an editor (only an admin account was available) and deleting the pack (a permanent delete on dev data).

## 6. End to end, budgets and docs

- [x] 6.1 `test/e2e/soundboard.spec.ts` with a short audio fixture in `test/fixtures/files/`: upload and play, favorite,
      search and chips, bulk delete and restore from Papelera, create a pack and attach it to a work day, protected
      routes (no session, editor deleting another person's sound / pack → skipped / 403). Verify: the spec is green.
- [x] 6.2 `performance.spec.ts` case for `/soundboard` (250 KB per-route JS, CLS); `bun run analyze` confirms howler is
      not in the entry chunk. Verify: the case passes and the report shows howler in its own lazy chunk.
      `/soundboard` initial JS 182 KB gzip, CLS 0; howler is its own 9.5 KB gzip chunk, reached only by `import()` from the
      page chunk. LCP passed in 2 of 4 local runs (1864 ms median); the failing runs had TTFB spikes up to 2.9 s against the
      remote test branch, and `/peticiones` failed and passed the same way in those runs.
- [x] 6.3 `AGENTS.md`: «Soundboard» entry in Known gotchas (storage in the drive folder, trash = delete, engine
      boundary, preload budget, packs and the calendar link) and the Product areas sentence.
      Verify: the entry names every rule that `architecture.spec.ts` enforces.
- [x] 6.5 Compact global bar: Pause and Resume merged into one button (label and icon follow `anyPlaying`), the volume
      slider loses its visible «Volumen global» label (kept as `aria-label`) and its fixed percentage, which now shows in
      a bubble that follows the thumb while dragging or with keyboard focus.
      Verify: `test/nuxt/SoundGlobalBar.spec.ts` (single toggle, idle reason, bubble visibility and position).
- [x] 6.6 The global bar loses its visible title and subtitle, takes «Subir sonido» after a separator, and moves into the
      page header's top-right corner (under the title below `lg`).
      Verify: `SoundGlobalBar.spec.ts` (compact, button order, `upload` event, `sr-only` reason) and
      `pages-soundboard.spec.ts` (bar inside the header, its «Subir sonido» opens the dialog).
- [x] 6.7 The global bar pins at the top centre of the content column while scrolling from `lg`, and docks at the bottom
      above the floating navigation bar below `lg` (no top pinning there). AppTopbar publishes `--mobile-bar-h` and folds
      `--mobile-dock-h` into `--mobile-nav-h`.
      Verify: `SoundGlobalBar.spec.ts` (dock classes and `--mobile-dock-h`, pinning on intersection), `pages-app.spec.ts`
      (topbar variables), `mobile-navigation.spec.ts` reads `--mobile-bar-h`.
- [ ] 6.4 Final gates: `bun run typecheck`, `bun run build`, `bun run test:unit`, `bun run test:nuxt`,
      `bun run test:coverage` (project thresholds), `bun run test:e2e`, `openspec validate soundboard --strict`.
      Verify: all green; any skipped step is reported with its reason.

## 7. Batch uploads

- [ ] 7.1 Add a file queue to the upload dialog, shown as a grid of cards (up to 3 columns), with independent fields,
      category suggestions, validation, removal and progress. Upload valid rows up to three at a time and register them
      one at a time, publish a send's successes to the page together, and close the dialog when every row is saved. Retry failed rows and clean up incomplete or abandoned uploads. Cap a batch at 20 files, read at most three
      durations at a time, and stop the batch on `soundboard_full`.
- [ ] 7.2 Add component coverage for selection, append, row edits and removal, validation, progress, partial results,
      retry and cleanup. Add isolated browser coverage for successful and mixed batches, keyboard operation and layout
      at 360 px and at least 1280 px.
- [ ] 7.3 Run typecheck, unit, Nuxt and isolated end-to-end tests, the coverage gate, build and strict OpenSpec
      validation. Verify the dialog in the browser at both widths and in both themes.

## 8. Long-audio player, background mini-player and 2-hour uploads

- [x] 8.1 Limits: `MAX_AUDIO_FILE_SIZE` (250 MB) and `maxFileSizeFor` in `shared/constants/files.ts`, used by
      `checkUploadFile` and `uploadInput` (413 / 422 name the right cap); `SOUND_MAX_BYTES` = 250 MB,
      `SOUND_MAX_DURATION_MS` = 2 h, `SOUND_INSTANT_MAX_MS` = 30 s, `SOUND_PLAYER_SKIP_S` = 15; messages; `formatSoundTime`
      renders `h:mm:ss` from one hour; `isLongSound`; migration `0020` replaces the CHECK `sounds_duration`.
      Verify: `validation-soundboard.spec.ts`, `validation-files.spec.ts`, `api-soundboard.spec.ts`, `api-files.spec.ts`.
      Done: the plan assumed no migration, but `sounds_duration` was a DB CHECK (1 … 30 000); `0020` widens it to 7 200 000.
      Drive copy (DropZone hint, dashboard empty state) names the 250 MB audio cap.
- [x] 8.2 Detail API and stream URL: `getSound` in `server/utils/sounds.ts`, `GET /api/soundboard/sonidos/:id`
      (`SoundDetail`, 404 `soundNotFound`), `GET /api/files/:id/content?stream=1` (3 h presign, `no-store`).
      Verify: `api-soundboard.spec.ts` (fields, 404), `endpoint-guards.spec.ts`, `api-files.spec.ts`.
- [x] 8.3 Engine: `useLongPlayer` (track kept next to the engine in the module singleton, see D12; with one detached `Audio` and a
      detached `effectScope` running `useMediaControls`; `open`, `play`, `pause`, `toggle`, `seek`, `skip`, `close`,
      own volume), one automatic recovery per opening, Media Session, `close()` on sign-out.
      Verify: `test/nuxt/useLongPlayer.spec.ts` with a fake audio element (play / pause / seek / skip, replace track,
      recovery once then error, retry, close, survives the caller's unmount, Media Session handlers).
- [x] 8.4 Pages and cards: `soundboard.vue` → `soundboard/index.vue`; `soundboard/[id].vue` (four states, player,
      details, actions); `SoundCard` «Abrir reproductor» and long cards; `useSoundPlayer` skips long sounds; upload copy.
      Verify: `SoundCard.spec.ts`, `pages-soundboard.spec.ts`, `useSoundPlayer.spec.ts`, new `pages-soundboard-sound.spec.ts`.
- [x] 8.5 Tray: `SoundMiniPlayer` (lazy in `AppShell`, hidden on its track's page), `--audio-tray-h`, the four selection
      bars and `<main>` padding stack above it.
      Verify: `SoundMiniPlayer.spec.ts` and the exact-class assertions of the selection bars and layouts.
      Done: the e2e at 360 px caught a pre-existing overflow: `SoundPackRow`'s loading skeletons (3 × 10 rem) scrolled the page
      horizontally after client-side navigation; the row now has `overflow-hidden` (`SoundPackRow.spec.ts`).
- [x] 8.6 E2E: fixture `test/fixtures/files/audio-largo.mp3` (~40 s); `soundboard-player.spec.ts` (upload long sound,
      card → page, details, real playback advances, seek, download link, add to pack, background → tray on `/archivos`,
      close); `routes-guard.spec.ts` covers `/soundboard/<uuid>`.
      Verify: the specs are green against the isolated test branch.
- [x] 8.9 Code-review fixes (2026-12-07, review of `d12cea0`):
      (a) `useLongPlayer`: the seek pending for a load lives in the engine (`pendingSeek`, one `loadedmetadata` listener), so a
      failed load no longer leaves a `once` listener that made the next track start mid-way.
      (b) `api-errors.ts` calls `closeLongPlayer()` on 401 and on a 403 by account status (login and `/pendiente` have no tray).
      (c) `SOUND_INSTANT_MAX_BYTES` (10 MB): a sound of up to 30 s must fit it, in `soundFileProblem` (`instantSize`) and in
      `registerSound` (409 `sound_invalid`), because the browser reports the duration and effects are decoded whole.
      (d) `useSoundBatchUpload.cancel()` + «Cancelar subida» in the dialog; leaving the page aborts PUTs in progress.
      Verify: `useLongPlayer.spec.ts`, `composables.spec.ts`, `validation-soundboard.spec.ts`, `api-soundboard.spec.ts`,
      `SoundUploadDialog.spec.ts`.
- [ ] 8.7 Gates: `bun run typecheck`, `test:unit`, `test:nuxt`, `test:coverage`, `test:e2e`, `build`, `bun run analyze`
      (`/soundboard/[id]` and the tray stay out of the entry chunk; 250 KB per route), `openspec validate soundboard --strict`.
      2026-12-07: typecheck, unit (1678), nuxt (1430+), coverage (3108 tests; 96.83 / 92.55 / 94.86 / 97.8 %), build and analyze
      pass; strict validation passes. JS: `/soundboard` 187 KB gzip (was 182), `/soundboard/<id>` 179 KB; the engine is its own
      ~1.5 KB chunk and the tray a lazy chunk. Full e2e: 286 / 295; every failing test passed on a rerun except the
      `/soundboard` LCP case, which failed three reruns on TTFB of 1.1–22.8 s against the remote test branch (client share
      LCP − TTFB ≈ 1.5–1.9 s; it passed earlier today at 1544 ms). The other failures were Neon errors (`fetch failed`,
      account setup 401 / 500). Left open until the e2e suite is green in one run.
- [x] 8.8 Browser verification with `bun run dev` (dev data, after a person applies `0020` to development): 360 px and
      ≥ 1280 px, dark and light, keyboard, console; `Range` seeking against the real bucket, the tray over a selection
      bar below `lg`. Then the AGENTS.md Soundboard entry and product paragraph.
      Done 2026-12-07 with playwright-core (headed Chromium; agent-browser is not installed), the person's account, after they
      applied `0020` to development. A 60-min, 27.5 MB MP3 uploaded and shown as «Largo» `1:00:00`; it streams through the 302
      of `?stream=1` and the dev bucket answers `Range` with 206 (seek to 30:00 asked `bytes=14385152-`); arrow keys, ±15 s,
      keyboard play with Enter, visible focus ring; background playback kept going across `/soundboard` → `/calendario`
      (other layout) → `/archivos`; after 16 min paused, seeking to 50:00 played with a 206 on the same signed URL and no
      recovery reload; at 360 px (dark and light) no horizontal scroll, targets ≥ 44 px, selection bar above the tray above the
      global bar; «Cerrar» removes the tray; 0 console errors. Fixed on the way: the elapsed time read «30:18 de 1:00:00»;
      with a total of an hour or more it now reads `h:mm:ss` too (`formatSoundProgress`, «0:30:18 de 1:00:00»).
      QA data left on dev: the sound «QA Prédica or3gz» (category «QA Reproductor») and its audio in the «Soundboard» folder.

## 9. Corrections after the frontend review (`SOUNDBOARD-FRONTEND-REVIEW.md`, 2026-12-08)

The review was a source review. «Browser» below is Chromium (playwright-core) on the real pages with the whole API
answered in the browser (`page.route`): no database, bucket or session was used. See design D15.

- [x] 9.1 Cold effects: the engine starts the download of a non-preloaded `Howl` on the first play and keeps the pending
      play itself (cancel before load never sounds). The howler fake no longer loads on `play()`.
      Verify: `useSoundPlayer.spec.ts` («con el presupuesto agotado…», «tocar mientras carga cancela…», «volver a tocar un
      sonido que sigue cargando no repite la descarga»). Browser: reproduced with the old engine (0 requests, card stuck on
      «Cargando»); with the fix 1 request and it plays; cancel stays idle and the next tap plays with no second download.
- [x] 9.2 Ambiguous registration: `registerSound` returns the caller's existing sound for the same file;
      `POST /api/soundboard/sonidos/descartar` trashes an upload only if no sound uses it; the dialog uses it for every
      cleanup and never deletes the file itself.
      Verify: `api-soundboard.spec.ts` («repetir el alta…», the three «descartar» tests), `endpoint-guards.spec.ts`,
      `architecture.spec.ts`, `SoundUploadDialog.spec.ts` (group «el registro se guardó pero su respuesta se perdió»:
      retry, remove, close, leave, and a genuinely abandoned upload). Browser: retry → one sound, no discard; remove /
      close → discard asked, nothing trashed, toast, one card.
- [x] 9.3 Long-player recovery: attempts scope `play()` results, `pendingSeek` survives a failed load, own `playing` flag.
      Verify: `useLongPlayer.spec.ts` («el rechazo tardío…», «si la recuperación falla antes de los metadatos…»).
      Browser: the 0:00 restart was reproduced with the old resume rule and now resumes at 20 s; the late rejection could
      not be reproduced in Chromium (its pending promise did not reject after the recovery started), so that guard rests
      on the unit test.
- [x] 9.4 Stopping a send (cancel, leave, board full) releases rows waiting for metadata, folder or ticket; no PUT starts
      on a stopped send; removed rows never probe; an unreadable file found while sending focuses its file error.
      Verify: `SoundUploadDialog.spec.ts` (group «detener un envío y lecturas de audio», six tests).
- [x] 9.5 Switching long sounds uses the new sound's duration until its metadata arrives.
      Verify: `useLongPlayer.spec.ts` («al cambiar de pista…»).
- [x] 9.6 The mini-player hides only while the full player is mounted.
      Verify: `SoundMiniPlayer.spec.ts` («si la página del sonido que suena responde 404 / 500…»). Browser: tray stays,
      Pause receives the click and keyboard focus, «Cerrar» works.
- [x] 9.7 «Reproducir en segundo plano» confirms on real playback.
      Verify: `pages-soundboard-sound.spec.ts` (three tests). Browser: no toast while the source is held; one toast and
      the navigation when it plays; error toast and no navigation when it fails.
- [x] 9.8 Selections over 100: trash in batches after one confirmation; the pack dialog explains the limit.
      Verify: `pages-soundboard.spec.ts` (group «más de 100 seleccionados»), `SoundPackDialog.spec.ts`. Browser: batches of
      100 and 1, one toast; dialog warning with both actions disabled, at 360 and 1280 px.
- [x] 9.9 Favorites are written one at a time per sound.
      Verify: `pages-soundboard.spec.ts` (group «favoritos: dos toques seguidos»). Browser: PUT, then DELETE.
- [x] 9.10 Layout: the Peticiones selection bar sits beside the trays from `lg`; the mini-player error has its own line and
      a visible «Reintentar».
      Verify: `PrayerSelectionBar.spec.ts`, `SoundMiniPlayer.spec.ts`. Browser at 1024, 1280 and 360 px: with the old class
      «Generar imágenes» and «Limpiar» were under the tray at 1024 and 1280 px (hit test); now both receive clicks and
      focus. Error message not clipped at 360 px (2 lines), «Reintentar» 127 × 45 px, no horizontal scroll.
- [x] 9.11 Grid progress, profiled first (production build, 300 cards, one effect, 4 s window): main thread busy 2009 ms
      (110 idle), 55 frames with the CPU throttled 4×. After (only the active card reads the progress; no width
      transition on its `<progress>`): 228 ms (91 idle), 192 frames at 4×, 129 at 6× (was 21).
      Verify: `SoundGrid.spec.ts`. What is left is the style recalculation of each 1 % step (daisyUI `:has()` rules
      invalidate the document): not changed.
- [x] 9.12 Oxlint (`bunx oxlint@1.50.0`, not installed): 0 warnings on the soundboard files.
- [x] 9.14 Registration and discard of the same file take turns: `soundFileTurn` (row lock on the file) is the first
      statement of the same `db.batch` as the deciding statement in `registerSound` and `discardSoundUpload`.
      Verify: `test/db/soundboard-upload-race.spec.ts` (`bun run test:db`, needs `CLOUDY_DB_TEST_URL`): «gana el alta…»,
      «gana el descarte…», «el turno es por archivo…»; `api-soundboard.spec.ts` checks the batch shape. Run 2026-12-08
      against a throwaway local PostgreSQL 19 with migrations 0000–0021 (3 passed; without the lock the first two fail
      with a registered sound whose audio is in the trash). Not run against a Neon branch or through the HTTP driver.
- [x] 9.15 A cancelled send releases a row whose folder or ticket request is still pending (`unlessStopped`).
      Verify: `SoundUploadDialog.spec.ts` («cancelar con la carpeta aún sin responder…», «cancelar con la firma aún sin
      responder…»).
- [x] 9.16 «Reproducir en segundo plano» drops its pending confirmation when the person leaves the page.
      Verify: `pages-soundboard-sound.spec.ts` («si la persona sale de la página antes de que el audio suene…», «empezar a
      navegar a otra página también cancela…»).
- [x] 9.17 A pending favorite survives a list refresh; the stored value wins over a stale list response.
      Verify: `pages-soundboard.spec.ts` («una recarga de la lista con el valor viejo…», «una lista pedida antes de la
      escritura…»).
      Browser, 9.15–9.17 (2026-12-08, headless Chromium on `bun run dev`, the whole API answered with `page.route`, entered
      client-side from `/login`; 360 and 1280 px, both themes, 100 checks, all passed): the star survives a list refresh
      during its write and a stale list after it, with no extra list request; the dialog unlocks with the folder or the
      ticket still pending, a late folder asks for no ticket, a late ticket is released once during the next send and
      never uploaded; leaving the sound page before the audio starts gives no toast and no redirect and the tray shows
      it playing, and staying gives one toast and the board. No horizontal scroll, no console errors besides the injected
      404s. Not checked in a browser: 9.14 (server only) and anything with real data or SSR of these pages.
- [x] 9.18 A 401/403 that answers a request sent in an earlier session is ignored: `useMe()` keeps a session counter
      (`sessionEpoch`, `useState('me-epoch')`; up on `clearMe()` and when `refreshMe()` returns another user id or none)
      and `$api` runs its 401/403 handling only when the counter is the one read before sending. The caller still gets
      the error. Several 401s of one session now redirect once.
      Verify: `test/nuxt/api-errors.spec.ts` (10 tests; the 6 on stale and repeated responses fail without the check).
- [x] 9.19 `test:db` guard: an app env file that exists and cannot be read stops the run instead of counting as
      missing (`readEnvFileIfPresent` in `scripts/env.ts`: `null` only on `ENOENT`; `protectedTargets` rethrows with the
      file name only).
      Verify: `test/unit/db-test-target.spec.ts` («un archivo de la app que existe y no se puede leer…», «los otros dos
      archivos legibles…»), `test/unit/env.spec.ts` (`readEnvFileIfPresent`).
      Ran for 9.18–9.19 (2026-12-08): `bun run typecheck` passes; `test:coverage` (unit + nuxt in full) 193 files, 3190
      tests, 96.87 / 92.65 / 94.91 / 97.85 %; e2e **targeted** with the person's go-ahead (`routes-guard`, `calendar`,
      `responsive-theme`: 84 passed; its setup applied `0021` to the **test** branch). Browser (headless Chromium on
      `bun run dev`, the whole API answered with `page.route`, entered from `/login`; 360 and 1280 px, both themes, 144
      checks, all passed): the mini-player survives Archivos / Soundboard / Calendario; a 401, a 403 by account status
      and a plain 403 held across a sign-out and sign-in of the same account leave the page, the session and the playing
      audio untouched while the caller gets the error; a 401 of the current session goes to `/login?redirect=…` and
      closes the player, signing in returns to the page, a plain 403 goes to `/acceso-denegado` (player kept), a 403 by
      account status to `/pendiente` (player closed); visible keyboard focus on the login form, no horizontal scroll, no
      console errors or hydration warnings.
      Browser with real data (2026-12-08, agent-browser's Chrome, headed, on `bun run dev`; the person signed in by
      hand with their admin account, real server, database and bucket): the 60-minute sound kept playing in the
      mini-player across Archivos / Calendario / Soundboard at 1280 px dark and 360 px light; three requests held in
      the page across a real sign-out and sign-in (1280 dark), and three more across a 401 of the current session and a
      new sign-in (360 light), were answered late with 401, 403 by account status and plain 403: each rejected for its
      caller and the page, the profile, the session counter and the playing audio did not change; in the current
      session a plain 403 went to `/acceso-denegado` (player kept) and a 401 to `/login?redirect=%2Farchivos` (player
      closed), and signing in returned to `/archivos`; full loads (SSR) of `/`, Archivos, Soundboard and Calendario at
      360 and 1280 px in both themes showed content, no horizontal scroll and no console errors or hydration warnings;
      keyboard focus on the login form is visible and in order; sign-out from the user menu and from the mobile menu
      works. Only the late 401/403 answers were simulated (a `fetch` wrapper for two test URLs). Not checked with real
      data: a 403 by account status of the current session (it needs a disabled account).
      Not done: the full e2e suite (9.13) and `bun run test:db` (needs `CLOUDY_DB_TEST_URL`).
- [x] 9.20 A pending favorite belongs to the session, not the user id: `useSounds().toggleFavorite` reads
      `useMe().sessionEpoch` at the tap (map key and overlay `owner` are that counter), so a write left by a session
      that ended is abandoned also when the **same account** signs back in on the tab: no queued request, no toast, no
      write into the new list, and a new tap sends its own write. If the abandoned write's request was saved and there
      is a session, the list is refetched once (`refreshNuxtData(SOUNDS_KEY)`). No delta spec.
      Verify: `pages-soundboard.spec.ts`, «favoritos: la misma cuenta sale y vuelve a entrar» (4 tests; all fail on the
      previous user-id comparison); the three «otra cuenta» tests pass unchanged.
      Ran (2026-12-08): `bun run typecheck` passes; `test:coverage` (unit + nuxt in full) 193 files, 3194 tests,
      96.87 / 92.66 / 94.91 / 97.85 %. Browser (headless Chromium on `bun run dev`, the whole API answered with
      `page.route`, signed in, out and in again through the UI without reloading; 360 and 1280 px, both themes, 72
      checks, all passed): with the PUT held and a DELETE queued across sign-out and sign-in, the DELETE is never sent,
      no toast, one list request and the star shows the stored value; a tap in the new session sends its own write at
      once and the old one does not undo it; a late failure gives no toast, no change and no list request; with nobody
      signed in nothing is requested when the write ends; a normal star / unstar sends one request each; no horizontal
      scroll, no console errors or hydration warnings.
      Browser with real data (2026-12-08, agent-browser's Chrome, headed, on `bun run dev`; the person signed in by
      hand twice with the same account, real server and database; only the first favorite PUT was held, by a `fetch`
      wrapper in the page): at 1280 px dark, star + unstar of one sound with the PUT held, sign-out from the user menu
      and sign-in again without reloading, then the PUT released: no DELETE sent, no toast, one list request, and the
      star showed the stored value; in the new session an unstar and a star sent one request each and the value
      survived a reload; at 360 px light the star was put back to its original value (one request, kept after a
      reload). No horizontal scroll, no console errors. Nothing else was written and nothing deleted.
      Not done: e2e (no route or protected flow changes; the suite stays with 9.13), `bun run test:db`, and with real
      data the held scenario at 360 px or in the light theme (it would need more sign-ins), a failing PUT and the
      signed-out case (those three only in the mocked browser run and the component tests).
- [x] 9.21 The list refresh after an audio load error never runs once the person left `/soundboard`. Cause: the page
      throttles it with `useThrottleFn(…, 5000)`, whose **trailing** call (a second load error inside the 5 s window)
      is a `setTimeout` that unmounting does not cancel, so it sent `GET /api/soundboard/sonidos` up to 5 s after leaving
      the page, e.g. on `/login` after signing out (answered 401 with a real server). Not tied to the mobile menu: the
      same request appeared at 1280 px when the sign-out fell inside the window. Fix: the throttled function does
      nothing after `onBeforeUnmount`; while mounted the burst still refetches at its start and once at its end.
      No delta spec.
      Verify: `pages-soundboard.spec.ts`, «audio que no carga» (2 tests; «si la persona deja la página dentro de la
      ventana…» fails without the fix: 3 list requests instead of 2).
      Ran (2026-12-08): `bun run typecheck` passes; `test:coverage` (unit + nuxt in full) 193 files, 3196 tests,
      96.88 / 92.68 / 94.94 / 97.85 %. Browser (headless Chromium on `bun run dev`, the whole API answered with
      `page.route`, audio content 404): a CDP initiator trace showed the extra request coming from the trailing throttle
      call (`onLoadError` → `index.vue` → `refresh`) ~4 s after sign-out at both 360 and 1280 px; with the fix none. The
      9.20 browser script (72 checks, 360 and 1280 px, both themes) passes with the list counted right after sign-out
      (its 1.5 s wait removed). Not done: real data, e2e.
- [ ] 9.13 Gates. Done 2026-12-08: `bun run typecheck` passes; `test:unit` 85 files / 1690 tests; `test:coverage` 191
      files, 3158 tests, 96.85 / 92.63 / 94.91 / 97.83 %; production build passes (built to a separate directory because
      a dev server was running on `.nuxt`); `openspec validate soundboard --strict` valid.
      **Not run: `bun run test:e2e`**: its setup migrates and truncates the test branch (it would apply the pending
      `0021`) and its teardown deletes bucket objects, which this task was told not to do; e2e cases for 9.1–9.10 are
      still to be written. It needs a person's go-ahead.
      **Browser check with dev data, done 2026-12-08** (headless Chromium, the person's admin session, real server and
      bucket, 360 and 1280 px, both themes): a batch of 7 audios of 29 s uploaded and registered in 14 s; the one left
      outside the preload budget requested its audio on the first tap and played, and cancelling before it loaded
      stayed idle; a registration whose response was dropped after the server saved it answered 201 with the same
      sound on retry (one row, one card), and removing such a row answered `{ discarded: false, registered: true }`;
      an upload that was never registered answered `{ discarded: true }` and no direct file delete was sent; two
      quick taps on a star sent PUT and then DELETE (after the PUT answered) and stayed unstarred after a reload; the
      60-minute sound sought to 20:00 with 206 `Range` answers, showed «0:20:00» with the error after the recovery
      failed, resumed at 20:00 with «Reintentar» and paused; «Reproducir en segundo plano» toasted once when it
      played; with its detail request answering 500 the tray stayed and Pause worked from the keyboard; the tray's
      error at 360 px showed two unclipped lines and «Reintentar»; no horizontal scroll, no target under 44 px,
      visible focus, Enter plays a card; console errors only from the injected failures.
      **Not checked with real data**: the Peticiones selection bar beside the tray (dev has no approved requests; seen
      only with the mocked API) and a selection over 100 (dev has 15 sounds).
      QA data left on dev: 9 sounds in the category «QA rev k7x2» and one audio «QA rev k7x2 abandonado» in Papelera.
