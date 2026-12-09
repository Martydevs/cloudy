# Tasks

No migrations, env vars or destructive steps are planned. If one turns out to be needed, it is handed to a person as
an exact command (AGENTS.md "No destructive actions by agents").

**Verification gates (AGENTS.md "Definition of done")**: after every task, `bun run typecheck` plus the tests that
cover it (`bun run test:unit`, `bun run test:nuxt`, and `bun run test:e2e` when it touches a user story or protected
route). At the end of every group: the full set plus `bun run test:coverage`, then browser verification with
`bun run dev` (agent-browser) at 360 px and ≥ 1280 px, dark and light themes, checking loading/empty/error/content
states, keyboard focus and console errors, with `.env.development` data only and the `cloudy-api` / OpenRouter calls
that would cost or mutate external state mocked with `page.route` where needed. Report what ran before ticking.

## 1. Shared YouTube transfer utility (no behavior change)

- [x] 1.1 Extract `withSignal`, `watchdog`, job create + poll, signed download with the 100 MB cap and stall, and job
  release from `app/composables/useYoutubeDriveImport.ts` into `app/utils/youtube-transfer.ts` (design D1); verify
  `test/nuxt/useYoutubeDriveImport.spec.ts`, `test/nuxt/youtube-drive-flows.spec.ts` and
  `test/nuxt/YoutubeDownloadTray.spec.ts` pass **unchanged**.
- [x] 1.2 Add unit tests for `youtube-transfer.ts` (job failure with service cause, 503 waking, 404 forgotten job,
  timeout, oversize from `sizeBytes` / `content-length` / streamed bytes, stall abort, abort releases the reader);
  verify `bun run test:unit` passes and the file's coverage meets the 92 % gate.
- [x] 1.3 Group gate: full suite + `bun run test:coverage` + `bun run test:e2e -- youtube-drive` green; browser check
  that «Guardar en el drive» (MP3 and MP4) still works at 360 px and ≥ 1280 px in both themes.

## 2. Soundboard import composable

- [x] 2.1 Add `messages.youtube.soundboard` copy in `app/utils/messages.ts` (design D8, Spanish, friendly and
  actionable); verify typecheck and that no new text is hard-coded in components.
- [x] 2.2 Implement `app/composables/useYoutubeSoundboardImport.ts` (design D2–D5): state in
  `useState('youtube-soundboard-imports')`, one active import per video, one-at-a-time `pump`, stages
  `queued → preparing → downloading → measuring → uploading → saving → done | error`, `mp3` job via the shared
  utility, `measureAudioDuration` + `soundFileProblem`, folder via `POST /api/soundboard/carpeta`, upload with
  `withThumbnail: false` and `complete` with `source: { videoId, format: 'mp3' }`, registration, `cancel`, `retry`,
  `dismiss`, `hasImports`, `of(videoId)`; verify with `test/nuxt/useYoutubeSoundboardImport.spec.ts` covering: success
  (one job, one upload into the Soundboard folder, one registration with the measured duration, job released, toast
  with `/soundboard/<id>` link); second `start` on the same video is ignored; a second video queues; cancel in each
  cancellable stage releases the job and the ticket and creates no sound; cancel refused in `saving`; oversize,
  unreadable, > 2 h and ≤ 30 s > 10 MB refused before any `/api/uploads` call; blocked video / 502 `service_failed` /
  503 waking / stalled download and upload; `soundboard_full` and `sound_invalid` discard and set full retry;
  code-less registration failure keeps the file and «Reintentar» re-registers **without** a new job or PUT; lost
  response + retry yields one sound; lost response + «Descartar» with `registered: true` keeps it and toasts
  `keptAfterAll`; plain «Descartar» posts to `/api/soundboard/sonidos/descartar` and never to `DELETE /api/files/:id`;
  401/403 ends with `messages.common.sessionChanged`.
- [x] 2.3 Register a `beforeunload` guard only while a soundboard import is active (design D7); verify in the
  composable test that it is added and removed with the active stages.
- [x] 2.4 Group gate: full suite + `bun run test:coverage`. There is no UI in this group, so browser verification is skipped and the report says so.

## 3. Dialog and video page action

- [x] 3.1 Implement `app/components/youtube/YoutubeSoundboardDialog.vue` (design D6): native `<dialog>` via the
  project's modal pattern, name prefilled from the title cut to 60, category with `<datalist>` from one `useApi()` fetch
  of `/api/soundboard/sonidos` per opening, `useFormSchema(soundUploadSchema)`, focus to the first invalid field,
  full-board notice that disables confirmation, the «El video sigue en YouTube…» note, and — when the video already has
  an import — its stage, progress (`role="status"` + `<progress>`), «Cancelar», error with «Reintentar» / «Descartar»,
  and success link «Abrir en el soundboard» to `/soundboard/<soundId>` (no automatic navigation); verify with
  `test/nuxt/YoutubeSoundboardDialog.spec.ts` (prefill and truncation, suggestions, fetch failure still allows
  confirm, validation messages and focus, double submit starts one import, reopen shows progress, full board,
  success link, error actions, labeled controls).
- [x] 3.2 Add «Mover a soundboard» to `app/components/youtube/YoutubeVideoMeta.vue` (lucide icon, default `btn`
  size, `btn-block sm:w-auto`), disabled with the existing block reason via `aria-describedby` when not downloadable,
  opening `LazyYoutubeSoundboardDialog` behind `v-if`, plus a status line for the active import like the drive one;
  verify by extending `test/nuxt/YoutubeVideoMeta.spec.ts` (shown for downloadable, disabled with reason for blocked,
  opens the dialog, status line per stage).
- [x] 3.3 Group gate: full suite + `bun run test:coverage`; `bun run analyze` confirms `/youtube/<id>` stays under
  250 KB gzip with the dialog in a separate chunk; browser check of the action, dialog states (form, suggestions,
  validation, progress, error, success) at 360 px and ≥ 1280 px in dark and light, keyboard-only flow, focus return
  on close, no console errors (mock `/api/youtube/jobs*` and the signed download with `page.route` on dev data).

## 4. Tray and navigation

- [x] 4.1 Add a «Mover a soundboard» section to `app/components/youtube/YoutubeDownloadTray.vue` (stage, progress,
  «Cancelar», «Reintentar», «Descartar», «Abrir en el soundboard») and mount the tray and its padding in
  `app/components/app/AppShell.vue` while a soundboard import exists (design D7); verify by extending
  `test/nuxt/YoutubeDownloadTray.spec.ts` and the AppShell padding test.
- [x] 4.2 Group gate: full suite + `bun run test:coverage`; browser check that an import continues while navigating
  to `/archivos` and `/soundboard`, the tray stacks correctly with the Canciones tray and the Soundboard mini-player,
  and the selection bars stay above it, at 360 px and ≥ 1280 px in both themes.

## 5. End-to-end against the stub

- [x] 5.1 Verify the `cloudy-api` stub's `mp3` file (`test/fixtures/files/stub-audio.mp3`) decodes in Chromium
  (duration readable); if not, serve a decodable fixture. Add stub scenario video ids for a long audio
  (> 30 s, e.g. `audio-largo.mp3`), an unreadable audio and an oversize `sizeBytes`, documented in
  `test/e2e/setup/constants.ts`; verify `bun run test:e2e -- youtube-drive` still passes.
- [x] 5.2 Add `test/e2e/youtube-soundboard.spec.ts`: an editor imports a downloadable video with a new category →
  the MP3 job was created (`cloudyStubCalls().jobsCreated`), the sound appears on `/soundboard` under its category, its
  file lives in the «Soundboard» folder, and it plays (card for the short fixture; `/soundboard/<id>` player for the
  long one, navigating client-side); success link opens the sound page; existing category typed in other case is
  reused; blocked video shows the reason and the action is disabled; `botCheckVd1` shows the service cause; oversize
  and unreadable audio upload nothing; cancel during download leaves no sound and no file; navigation during the
  transfer keeps it running and shows the toast elsewhere; full board (seeded to 300) refuses and leaves no file; lost
  registration response simulated with `page.route` (fulfil 504 after letting the request reach the server) followed
  by «Reintentar» → one sound, and by «Descartar» → sound kept with the «sí se había guardado» message; no session and
  wrong role on `/youtube/<id>` are denied. Verify `bun run test:e2e -- youtube-soundboard` passes (identities and keys
  unique per run).
- [x] 5.3 Add a «YouTube → soundboard» entry to AGENTS.md "Known gotchas" (Soundboard folder, YouTube source tag,
  100 MB cap kept, registration-only retry, discard semantics, separate one-at-a-time queue, tray section); verify it
  matches the implemented behavior and the spec.
- [ ] 5.4 Group gate: full suite + `bun run test:coverage` + full `bun run test:e2e`; final browser pass of the whole
  flow at 360 px and ≥ 1280 px, dark and light, keyboard and screen-reader labels, no console errors.

## Verification log (2026-12-09)

What ran, and what is still open. **5.4 stays unticked**: it needs a green full e2e run (see below). The browser check on
`.env.development` data was done once, at the end, for groups 1, 3 and 4 together (see "Browser check on dev").

- `bun run typecheck`: clean after every task.
- `bun run test:coverage` (unit + nuxt): 196 files, 3 308 tests passed; statements 96.96 %, branches 92.83 %, functions
  95.01 %, lines 97.89 % (gate 92). `youtube-transfer.ts` 100 / 94.6 / 95 / 100; `useYoutubeSoundboardImport.ts`
  99.4 / 97.4 / 97.4 / 100. The run after group 2 overlapped the first edits of group 3; the run after groups 3–4 and the
  final one were clean.
- 1.1: `useYoutubeDriveImport.spec.ts`, `youtube-drive-flows.spec.ts` and `YoutubeDownloadTray.spec.ts` passed unchanged
  (54 tests). 1.2: the tests live in `test/nuxt/youtube-transfer.spec.ts` (23 tests), not in `test/unit`: the utility uses
  Nuxt auto-imports and `useApi()`.
- 1.3 / 5.1: `bun run test:e2e youtube-drive` passed (5 tests) before and after the stub change.
- 2.3: the `beforeunload` guard is module-level in the composable (synced on every state write), not in the tray.
- 3.3: `bun run analyze` built; `YoutubeSoundboardDialog` is a dynamic entry in its own chunk (2.8 KB gzip), the composable
  chunk is 2.1 KB gzip, and the static JS of `/youtube/<id>` (entry + page) is ≈ 174 KB gzip. `performance.spec.ts` passed
  for `/youtube/okShortVid1` (LCP 1 316–1 640 ms, CLS 0.0019).
- 5.1: `stub-audio.mp3` decodes in Chromium (3 s); no replacement was needed. New stub ids: `longAudVid1`, `badAudVid01`,
  `bigAudVid01` (`SOUNDBOARD_IMPORT_VIDEOS` in `test/e2e/setup/constants.ts`).
- 5.2: `bun run test:e2e youtube-soundboard` passed (15 tests). Two deviations from the task text: the full board is a
  `page.route` 409 `soundboard_full` on the registration (300 sounds are not seeded into the shared test branch; the dialog's
  pre-check with 300 is a component test), and the service cause uses `itemBotChk1` (`botCheckVd1` already fails on the probe,
  so the page never shows the action). The e2e caught one bug the component test had mirrored: the dialog read the sound
  list as an array instead of `{ items }`.
- 5.4: full `bun run test:e2e`: 28 of 29 files and 310 of 315 tests passed. The 5 failures are all in
  `performance.spec.ts`, on pages this change does not touch (LCP of `/solicitudes`, `/calendario`, `/peticiones`,
  `/soundboard`, and the 2 s file-search budget), with TTFB between 3 and 5 s against the remote test branch; a second run
  of that file alone failed 5 again with a different set (`/archivos/<id>` instead of `/calendario`). Not fixed here.
- Visual check, **on the test environment only** (`YT_SOUND_SHOTS=1`, Chromium, 360 px and 1280 px, dark and light): dialog
  form, progress, error and done, the status line on the video page and the tray section on `/archivos`. The e2e also covers
  the keyboard flow at 360 px (Enter opens, validation moves focus, Escape closes and focus returns to the action), 44 px
  controls and no horizontal scroll.

### Browser check on dev (agent-browser, the person's admin session)

`cloudy-api` was never called: an init script replaced `fetch` for `/api/youtube/health`, `/api/youtube/videos/*`,
`/api/youtube/jobs*` and the signed download (bytes of `stub-audio.mp3` / `stub-video.mp4`). The drive, the bucket and the
Soundboard endpoints were the real dev ones.

- 1280 px, dark: the action on `/youtube/<id>`; the dialog opened with Enter, name cut to 60, the three dev categories
  suggested, nothing requested before confirming; Enter with an empty category → message next to the field, focus on it;
  progress in the dialog, on the video page and in the tray; «Cancelar» with the keyboard → job released, toast inside the
  dialog, focus on the name; errors with «Reintentar» / «Descartar» for the bot check, 150 MB and an unreadable audio
  (nothing uploaded); full board → notice and confirm disabled; Escape closes and focus returns to the action.
- One **real** import end to end: started on the video page, dialog closed, client navigation to `/archivos` and then
  `/soundboard` while it ran; it went through uploading and saving (no «Cancelar» while saving), the toast appeared on
  `/soundboard`, the new card showed up without a reload and played.
- Stacking with the Canciones tray (state faked in the browser), the Soundboard mini-player (a real long sound playing) and
  the Soundboard selection bar: at 1280 px the three trays stack YouTube → Canciones → mini-player with the bar beside
  them; at 360 px bar → dock → YouTube → Canciones → mini-player → selection bar. No overlaps, no horizontal scroll. With
  all three trays open on a 740 px tall phone the selection bar ends above the screen (documented: collapse a tray).
- 360 px, light: video page, dialog form (controls 45 px), progress and cancel. 1280 px, light: dialog form with visible focus.
- Group 1: «Guardar en el drive» as Audio MP3 (360 px) and Video 720p (1280 px) both ended «ya está en el drive».
- No page errors and no console errors or warnings in the whole pass.
- Not repeated on dev (covered by the e2e): the done state inside the dialog, the lost registration response, and the
  long-audio import.
- **QA data left on dev** (remove it when convenient): the sound «QA Mover a soundboard» (category «QA», its MP3 in the
  «Soundboard» folder) and two files in the drive root, «QA Mover a soundboard- un video de prueba … caracteres.mp3» and
  «….mp4».

## Workflow follow-up

- Implementation requires a separate explicit apply request; this change is proposal-only until then.
- Open a PR from `youtube-soundboard-import` into `main` once the merge gates in AGENTS.md pass.
- Archive the change after review.
