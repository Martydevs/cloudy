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

- [ ] 1.1 Extract `withSignal`, `watchdog`, job create + poll, signed download with the 100 MB cap and stall, and job
  release from `app/composables/useYoutubeDriveImport.ts` into `app/utils/youtube-transfer.ts` (design D1); verify
  `test/nuxt/useYoutubeDriveImport.spec.ts`, `test/nuxt/youtube-drive-flows.spec.ts` and
  `test/nuxt/YoutubeDownloadTray.spec.ts` pass **unchanged**.
- [ ] 1.2 Add unit tests for `youtube-transfer.ts` (job failure with service cause, 503 waking, 404 forgotten job,
  timeout, oversize from `sizeBytes` / `content-length` / streamed bytes, stall abort, abort releases the reader);
  verify `bun run test:unit` passes and the file's coverage meets the 92 % gate.
- [ ] 1.3 Group gate: full suite + `bun run test:coverage` + `bun run test:e2e -- youtube-drive` green; browser check
  that «Guardar en el drive» (MP3 and MP4) still works at 360 px and ≥ 1280 px in both themes.

## 2. Soundboard import composable

- [ ] 2.1 Add `messages.youtube.soundboard` copy in `app/utils/messages.ts` (design D8, Spanish, friendly and
  actionable); verify typecheck and that no new text is hard-coded in components.
- [ ] 2.2 Implement `app/composables/useYoutubeSoundboardImport.ts` (design D2–D5): state in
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
- [ ] 2.3 Register a `beforeunload` guard only while a soundboard import is active (design D7); verify in the
  composable test that it is added and removed with the active stages.
- [ ] 2.4 Group gate: full suite + `bun run test:coverage`. There is no UI in this group, so browser verification is skipped and the report says so.

## 3. Dialog and video page action

- [ ] 3.1 Implement `app/components/youtube/YoutubeSoundboardDialog.vue` (design D6): native `<dialog>` via the
  project's modal pattern, name prefilled from the title cut to 60, category with `<datalist>` from one `useApi()` fetch
  of `/api/soundboard/sonidos` per opening, `useFormSchema(soundUploadSchema)`, focus to the first invalid field,
  full-board notice that disables confirmation, the «El video sigue en YouTube…» note, and — when the video already has
  an import — its stage, progress (`role="status"` + `<progress>`), «Cancelar», error with «Reintentar» / «Descartar»,
  and success link «Abrir en el soundboard» to `/soundboard/<soundId>` (no automatic navigation); verify with
  `test/nuxt/YoutubeSoundboardDialog.spec.ts` (prefill and truncation, suggestions, fetch failure still allows
  confirm, validation messages and focus, double submit starts one import, reopen shows progress, full board,
  success link, error actions, labeled controls).
- [ ] 3.2 Add «Mover a soundboard» to `app/components/youtube/YoutubeVideoMeta.vue` (lucide icon, default `btn`
  size, `btn-block sm:w-auto`), disabled with the existing block reason via `aria-describedby` when not downloadable,
  opening `LazyYoutubeSoundboardDialog` behind `v-if`, plus a status line for the active import like the drive one;
  verify by extending `test/nuxt/YoutubeVideoMeta.spec.ts` (shown for downloadable, disabled with reason for blocked,
  opens the dialog, status line per stage).
- [ ] 3.3 Group gate: full suite + `bun run test:coverage`; `bun run analyze` confirms `/youtube/<id>` stays under
  250 KB gzip with the dialog in a separate chunk; browser check of the action, dialog states (form, suggestions,
  validation, progress, error, success) at 360 px and ≥ 1280 px in dark and light, keyboard-only flow, focus return
  on close, no console errors (mock `/api/youtube/jobs*` and the signed download with `page.route` on dev data).

## 4. Tray and navigation

- [ ] 4.1 Add a «Mover a soundboard» section to `app/components/youtube/YoutubeDownloadTray.vue` (stage, progress,
  «Cancelar», «Reintentar», «Descartar», «Abrir en el soundboard») and mount the tray and its padding in
  `app/components/app/AppShell.vue` while a soundboard import exists (design D7); verify by extending
  `test/nuxt/YoutubeDownloadTray.spec.ts` and the AppShell padding test.
- [ ] 4.2 Group gate: full suite + `bun run test:coverage`; browser check that an import continues while navigating
  to `/archivos` and `/soundboard`, the tray stacks correctly with the Canciones tray and the Soundboard mini-player,
  and the selection bars stay above it, at 360 px and ≥ 1280 px in both themes.

## 5. End-to-end against the stub

- [ ] 5.1 Verify the `cloudy-api` stub's `mp3` file (`test/fixtures/files/stub-audio.mp3`) decodes in Chromium
  (duration readable); if not, serve a decodable fixture. Add stub scenario video ids for a long audio
  (> 30 s, e.g. `audio-largo.mp3`), an unreadable audio and an oversize `sizeBytes`, documented in
  `test/e2e/setup/constants.ts`; verify `bun run test:e2e -- youtube-drive` still passes.
- [ ] 5.2 Add `test/e2e/youtube-soundboard.spec.ts`: an editor imports a downloadable video with a new category →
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
- [ ] 5.3 Add a «YouTube → soundboard» entry to AGENTS.md "Known gotchas" (Soundboard folder, YouTube source tag,
  100 MB cap kept, registration-only retry, discard semantics, separate one-at-a-time queue, tray section); verify it
  matches the implemented behavior and the spec.
- [ ] 5.4 Group gate: full suite + `bun run test:coverage` + full `bun run test:e2e`; final browser pass of the whole
  flow at 360 px and ≥ 1280 px, dark and light, keyboard and screen-reader labels, no console errors.

## Workflow follow-up

- Implementation requires a separate explicit apply request; this change is proposal-only until then.
- Open a PR from `youtube-soundboard-import` into `main` once the merge gates in AGENTS.md pass.
- Archive the change after review.
