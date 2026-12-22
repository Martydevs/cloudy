# Cloudy — Agent & Contributor Guide

Cloudy is the internal media drive for a Christian church's multimedia & audio production team. Team
members (admins and editors) upload, organize, preview, comment on and recover media files. Guests
send material from a public page into an approval queue that the team reviews live.

**Rules**: this file is the single source of project rules. New work is specified with the spec framework
installed in the repo (see "Workflow"); there is no other governance document, and the framework's own
configuration must point here instead of copying these rules.

**Product areas today**: the shared drive (folders, files, comments, trash, activity), guest uploads and the team's approval queue,
users and roles (admin / editor), YouTube downloads and playlists, Canciones (Letras.com lyrics turned into `.pptx` slides) and
Peticiones (approved guest prayer-request photos whose text a model reads, an editor corrects and verifies, and an OpenRouter preset
then draws onto a template; editors can also add a request themselves from the page, approved on upload) and Calendario (the team's work days:
admins schedule them with time ranges, members and attached material; each time range is a shift with its own status, which only the people assigned to the day change, and finishing a shift needs a photo that is kept in a drive folder; every dashboard page shows the day that is in progress) and Soundboard (`/soundboard`: sound effects that play instantly during activities, grouped by category, with personal favorites, global play / pause / stop and volume, and team sound packs that admins attach to a work day; the audio is a normal drive file; sounds longer than 30 s, up to 2 h, are streamed in their own page `/soundboard/<id>`). Media keeps playing across dashboard navigation (YouTube, drive audio/video, long sounds and short effects) and a playback tray (`MediaTray`) shows its controls on the other pages; see "Continuous playback" in Known gotchas. How each area behaves in detail, and the decisions that shaped it, are recorded in "Known gotchas" below.
Asistente (`/asistente`) provides private chats about Cloudy's data through seven read-only lookups.
The old background image-text extraction (`files.text_*`) was removed (migration `0011`); Peticiones reads photos on demand into its own table.

## Stack

| Area | Choice |
|------|--------|
| Framework | Nuxt 4 (Vue 3.5, Nitro 2, h3 1) · TypeScript strict · **Bun** as package manager |
| Database | Neon PostgreSQL · Drizzle ORM (`drizzle-orm/neon-http`) · migrations with `drizzle-kit` |
| Auth & auth emails | Neon Auth via `@neondatabase/auth/server` toolkit + custom h3 adapter (roles/approval live in our `profiles` table) |
| File storage | Neon Object Storage (S3-compatible, path-style) via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` |
| UI | Tailwind CSS 4 + daisyUI 5 (themes `cloudy` dark default, `cloudy-light`) · `@nuxt/icon` with **lucide** only · `@nuxt/fonts` (DM Sans) · plain `<img>` (no `@nuxt/image`: media is private, served by presigned redirects) |
| Utilities | `@vueuse/nuxt` (auto-imported) |
| Calendar | SVAR Vue Calendar (`@svar-ui/vue-calendar` + `vue-core`, `calendar-locales`, `core-locales`, **exact versions**), open edition (day/week/month), read-only, only inside `app/components/calendar/WorkCalendar.vue` |
| Audio | howler.js (`howler`, **exact version**, Web Audio), loaded with a dynamic `import()` only inside `app/utils/sound-engine.ts` (Soundboard) |
| Forms | Regle (`@regle/schemas`) over zod schemas (`zod/mini`) in `app/utils/form-schemas.ts`, always through `useFormSchema` (`app/utils/form-schema.ts`) · `@regle/nuxt` (auto-imports and its plugin, loaded normally) |
| Tests | Vitest projects `unit` / `nuxt` / `e2e` · `@nuxt/test-utils` · `playwright-core` (Chromium) |
| AI | AI SDK v7 (`generateText`, `streamText`) · OpenRouter via `@openrouter/ai-sdk-provider` · `@preset/pray-requests-transcription` reads one guest photo (signed URL, structured output `{ hasText, text }`), `@preset/pray-requests-image-generation` draws verified text onto a template, and `@preset/cloudy-assistant` streams chat replies with read-only lookups. Each preset picks the model and holds its system prompt in OpenRouter. Integration code is isolated in `server/ai/` |
| Deploy | Vercel (Nitro `vercel` preset, SSR, Vercel Cron) |

Do not add dependencies or external services without a justification in the change's design document
(principle II).

## Commands

```bash
bun install
bun run dev              # http://localhost:3000 — loads .env.development
bun run build
bun run typecheck
bun run test:unit        # test/unit — pure logic
bun run test:nuxt        # test/nuxt — components (happy-dom, loads .env.test)
bun run test:e2e         # test/e2e — real browser against the test branch (.env.test)
bun run test:coverage    # unit + nuxt with coverage thresholds
bun run test:db          # test/db — regressions that need a real PostgreSQL; skipped unless CLOUDY_DB_TEST_URL is a disposable migrated database
bun run db:generate      # new Drizzle migration from server/db/schema.ts
bun run db:migrate       # development branch · db:migrate:test · db:migrate:prod
bun run storage:setup    # bucket CORS, development · storage:setup:test · storage:setup:prod
```

`bun run analyze` builds with [Sonda](https://sonda.dev) enabled and writes interactive bundle reports
(client + server) to `.sonda/`. Sonda is off in normal builds; use it to check the 250 KB per-route budget.

## Project layout

```text
app/        pages · layouts (auth = access frame, public, dashboard, calendar, assistant, player) · components · composables · middleware · utils
shared/     rules used by BOTH client and server: validation, permissions, file constants, API types
server/     db/schema.ts · utils/ (db, auth, session, storage, …) · middleware/ · api/ · routes/api/auth
            ai/ (providers/, one folder per AI use case, index.ts = only public API; imported as #server/ai)
test/       unit/ · nuxt/ · e2e/
spec dir   artifacts of the spec framework in use (changes, proposals, designs, tasks, specs); the folder name is the framework's
```

## Reuse before writing (principle II)

Before writing any helper, look in this order and use the first match:

1. **Nuxt auto-imports** — `useFetch`/`$fetch`, `useState`, `useCookie`, `useHead`, `navigateTo`, h3 utils.
2. **VueUse** — e.g. `useLocalStorage`, `useBreakpoints(breakpointsTailwind)`, `onClickOutside`,
   `onKeyStroke`, `useScrollLock`, `useDropZone`, `useFileDialog`, `useObjectUrl`, `refDebounced`,
   `useIntervalFn` + `useDocumentVisibility` + `useOnline`, `useInfiniteScroll`,
   `useOffsetPagination`, `useTimeAgoIntl`, `useConfirmDialog`, `useClipboard`, `useShare`,
   `useMediaControls`, `useTimeoutFn`, `useElementVisibility`.
3. **daisyUI components** — `drawer`, `modal`, `dropdown`, `toast`, `card`, `badge`, `swap`, `skeleton`…
4. **Installed packages** — then, and only then, custom code.

Exceptions already decided: theme uses a `useCookie` (SSR, no flash) instead of `useColorMode`; data
fetching uses Nuxt `useFetch`, not VueUse.

## Rules by principle

**I. Performance** — Mobile 4G budgets: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1, initial JS ≤ 250 KB
gzip per route. Index every filtered/sorted column; no N+1 queries; cursor pagination. **Never stream
file binaries through server functions** (Vercel body limit ~4.5 MB): browsers upload/download
directly with presigned URLs. The bounded exception is the lyrics `.pptx` of Canciones (see Known gotchas); the generated prayer-request image of Peticiones no longer travels back as a
response: it is born in the server function and uploaded from there to the bucket (≤ 4 MB), then served by presigned redirects like any file. Lazy-load images and non-critical components at the component level (a thumbnail is optional: an image without one loads only near the viewport, inside a fixed-size box) (`Lazy*` behind `v-if` for UI that only appears after an action or a later state, e.g. `LazyItemDialogs`).
Guest upload (one step): at `/upload` the guest fills name + optional note + files in one form
(`GuestUploadForm` → `POST /api/public/submissions`, then `POST /api/public/submissions/:id/complete`) and the
submission lands straight in the team's queue; the only approval is staff approving/rejecting the files. No guest
cookies, no access request. Limits: 5 submissions per hour per network (`guest:<hashSender(ip)>`); closing a send
(`complete`) allows 60 per hour per network, since many guests share one Wi-Fi. The team pulse cursor overlaps by
`PULSE_OVERLAP_MS` and the client announces each id once.

**II. Functional & effective** — Deliver user stories as independent, shippable slices. YAGNI. Failed
flows must leave no orphans or half-written rows and must tell the user what to do next.

**III. Mobile first** — Base classes target phones; `sm:`/`md:`/`lg:` only extend. 360 px minimum, no
horizontal scroll. Touch targets ≥ 44 px: default `btn`/`input` (45 px with our theme) are fine;
**never use `btn-sm`/`btn-xs` as the base size** (only `lg:btn-sm`). Nothing discoverable only on
hover. Check every screen at 360 px and ≥ 1280 px.

**IV. Code quality** — `<script setup lang="ts">`, Composition API, small single-purpose components,
logic in composables. No `any` without a justifying comment. Shared rules live once in `shared/`.
Every endpoint validates input and calls the session/role guard server-side — hiding UI is not
authorization. Neon Auth, storage, AI, the `cloudy-api` service (YouTube downloads, lyrics extraction and lyrics presentations) and background work are
accessed **only** through `server/utils/auth.ts`, `server/utils/storage.ts`, `server/ai/` (via `server/utils/prayer-images.ts` and `server/utils/prayer-transcripts.ts`), `server/utils/cloudy-api.ts`
and `server/utils/background.ts`. No demo code, dead code or secrets. Typecheck and build must pass.
Forms validate with a zod schema from `app/utils/form-schemas.ts` through `useFormSchema` — never `useRegle`/`useRegleSchema`
directly (`test/unit/architecture.spec.ts` enforces it). Schemas mirror `shared/validation` (messages and limits come from there);
the server stays the authority and `test/nuxt/form-schemas.spec.ts` checks both agree.

**V. Testing** — Unit tests for pure logic and business rules; component tests for stateful/role-
dependent components; e2e for every user story and every protected route (no session + wrong role).
Every bug fix ships a regression test. Select elements with `getByRole`/`getByLabel`. Coverage ≥ 80 %
lines in `server/utils/**` and `shared/**` (the minimum); the project gate in `vitest.config.ts` is 92 % on
statements, branches, functions and lines for unit + nuxt together. E2E never touches dev/prod data: everything comes
from `.env.test` (test branch DB, bucket, Neon Auth); identities and storage keys are unique per run (`e2e/<runId>/`).

**VI. UX consistency** — Colors only via daisyUI semantic classes/theme tokens (no hard-coded colors);
lucide icons; DM Sans. Every data view renders four states: loading (`SkeletonList`), empty
(`EmptyState`), error with retry (`ErrorState`), content. Destructive actions confirm
(`ConfirmDialog`); completed actions show a toast. UI copy in **Spanish**, friendly and actionable.
Toast texts, API-error fallbacks and `ErrorState` copy live in `app/utils/messages.ts`; API errors reach the
user only through `serverMessage()` (never raw `data.message`/`statusMessage`).
WCAG 2.2 AA in both themes, visible focus, keyboard navigable, labeled controls, reduced motion
respected. Do not use `text-warning` on `base-100` in the light theme (1.85:1 contrast).

## No destructive actions by agents (project rule)

Agents never **execute** destructive actions in this project, **even if the user asks**: no `TRUNCATE`,
`DROP`, `DELETE FROM` or column/constraint drops against any database or branch (dev, test or prod), no
deleting storage objects or buckets, no deleting Neon branches/databases, no `rm -r`/`rm -f`,
`Remove-Item -Recurse/-Force`, `git reset --hard`, force pushes, `git clean -f`, `git branch -D` or
discarding uncommitted work. Instead, hand the exact command or SQL to the person so they run it themselves
(e.g. in the Neon SQL editor). Writing application code that deletes data (trash purge, cron cleanup) is
still fine; executing it ad hoc is not. Enforced by `.claude/hooks/block-destructive.mjs` (PreToolUse on
Bash, PowerShell and MCP tools, including scripts those commands run) and `permissions.deny` in
`.claude/settings.json`; agents must not edit either. The e2e suite still resets its own isolated test
branch (`test/e2e/setup/global-setup.ts`) as part of `bun run test:e2e`.

## Platform & security constraints

- Vercel functions are stateless: no shared in-memory state (rate limits live in Postgres, "realtime"
  is client polling every 5 s, scheduled work uses Vercel Cron → `/api/cron/cleanup`).
- Secrets only in env vars mapped through `runtimeConfig` (`NUXT_*`); never in code or the client.
- Schema changes only via Drizzle migrations; never edit the production database by hand.
- Guests: store only name + note; IPs only as salted hashes.

## Environments and variables (names only)

One Neon branch per environment, one env file per branch, **same variable names in every file**
(template: `.env.example`): `.env.development` (dev server, `db:migrate`, `storage:setup`), `.env.test`
(e2e and component tests, `*:test` scripts) and `.env` (production values for `preview` and `*:prod`).
Nuxt picks the file with `nuxi --dotenv`; drizzle-kit and scripts use `APP_ENV`
(`development` by default, never production by omission) through `scripts/env.ts`. Bun's own `.env` auto-loading is
off (`bunfig.toml`, `env = false`) so no command silently inherits another branch. In Vercel there are no
files: set the same names per environment in the project settings.

`NUXT_DATABASE_URL`, `NUXT_NEON_AUTH_BASE_URL`,
`NUXT_NEON_AUTH_COOKIE_SECRET`, `NUXT_AWS_ENDPOINT_URL_S3`, `NUXT_AWS_ACCESS_KEY_ID`,
`NUXT_AWS_SECRET_ACCESS_KEY`, `NUXT_AWS_REGION`, `NUXT_S3_BUCKET`, `NUXT_PUBLIC_SITE_URL`,
`NUXT_OPENROUTER_APIKEY` (empty = Peticiones and Asistente report that AI is unavailable), `NUXT_OPENROUTER_BASE_URL` (empty = OpenRouter; e2e only),
`NUXT_EXA_APIKEY` (optional Exa web search in Asistente; empty = search disabled, ordinary chat works), `NUXT_EXA_BASE_URL` (empty = Exa; e2e only),
`NUXT_CLOUDY_API_URL` + `NUXT_CLOUDY_API_KEY` (YouTube downloads, lyrics extraction and lyrics presentations; empty = the pages answer "not configured"; e2e point the URL
at `test/e2e/setup/cloudy-api-stub.ts`), `CRON_SECRET`, `NUXT_RATE_LIMIT_SALT`. `NUXT_NEON_JWKS_URL` is present but intentionally unused in v1. There is no Neon Realtime
config: "realtime" is client polling (`/api/realtime/pulse`).
Never print or commit their values.

## Known gotchas

- `@neondatabase/auth/next/*` does **not** work in Nitro — use `@neondatabase/auth/server`
  (`createAuthServer`, `handleAuthProxyRequest`); requires `nitro.experimental.asyncContext: true`.
- Neon Object Storage: set `forcePathStyle: true`; `CopyObject` is not supported (reuse keys instead).
- `drizzle.config.ts` must read `NUXT_DATABASE_URL` (not `DATABASE_URL`).
- Theme lives in the `cloudy-theme` cookie and is applied as `data-theme` on `<html>` during SSR.
- Neon Auth (Better Auth 1.7) rate-limits `sign-in`/`sign-up` to **3 per 10 s per IP and path**, and the
  window restarts from the last *accepted* request. All e2e logins share one IP: always go through
  `signedInAs`/`ensureAccount`/`login` in `test/e2e/setup/fixtures.ts` (they pace per path and retry one
  429); never call the auth API directly from a spec. Many sign-ins in a row also trip a longer lockout (429 with
  `retry-after` ≈ 250 s, too long to wait in a test), so `signedInAs` signs each account in through the UI **once per
  spec file** and reuses its cookies afterwards (checked with `/api/me`; it signs in again if the session was closed).
  Back-to-back e2e runs share that lockout: leave ~5 min between runs that log in a lot.
- The Neon auth client *throws* its own normalized codes (`bad_jwt`, `invalid_credentials`, …), not Better
  Auth's; `useAuthClient` maps what pages need (e.g. a used reset link → `INVALID_TOKEN`).
- AI: OpenRouter serves the two Peticiones use cases (reading a request's photo and generating the prayer image) and the
  assistant chat. With an empty `NUXT_OPENROUTER_APIKEY` no model is called. E2E run against a local chat-completions stub
  (`test/e2e/setup/openrouter-stub.ts`) through `NUXT_OPENROUTER_BASE_URL`, so they never call OpenRouter.
- Asistente (change `assistant-chat-foundation`): `app/layouts/assistant.vue` uses `AppShell chat` with `sidebar` and
  `menu` slots. The mobile sheet focuses «Nuevo chat» and shows «Recientes» and the account controls. Migration `0022`
  creates `assistant_threads`, `assistant_messages` (parts as `jsonb`) and `assistant_feedback`. Each statement in
  `server/utils/assistant-threads.ts` scopes access to the owner's `user_id`; another person's chat returns 404 for
  editors and admins alike. The reply slot expires after 130 s. Cron cleanup step 9 removes threads inactive for 30 days.
  The seven read-only lookups in `server/utils/assistant-lookups.ts` return up to 20 items, 31 days and about 6 KB,
  with an internal `pagina` path, `hoy` on calendar results, and no emails, IDs or external URLs. Questions about
  Peticiones point to `/peticiones`. Limits are 4 000 characters per prompt, 200 messages per thread, 60 sends per hour
  (`assistant:<userId>`) and up to five lookups per reply. That cap is counted where lookups run (`buildAssistantTools`,
  one counter per reply, `toolCallConcurrency: 1`), because a model can ask for several in one step; `isStepCount(6)` only
  bounds steps. A person's display name that is an e-mail (a profile created without a name) leaves as «Integrante».
  `capResult` slims nested detail before dropping items and never drops the last one (an empty list reads as "nothing
  found"). Tool errors raised by the AI SDK itself (unknown tool, invalid input) are shown and stored as a fixed Spanish
  text (`shownToolError`); our own lookup errors are thrown with an empty `name`, so they arrive without a prefix.
  **End of a turn**: only an abort of the request's own signal («Detener», or the person left) is a stop and stores the
  partial text; a timeout (60 s per step, 110 s in total) also ends with the SDK's `abort` chunk, so `streamAssistantReply`
  turns it into `reply_failed` (nothing stored, error chunk, «Reintentar»). The stream closes only after the reply is
  saved (`onEnd` awaits it). Unfinished lookup parts are never stored. The `close` listener is attached before the first
  `await`. A retry of a message that already has a stored reply answers 409 `message_conflict`, and the browser shows the
  stored thread instead of retrying again. Whether a Vercel function sees the client disconnect is not verified: test
  «Detener» on a preview.
  The `@preset/cloudy-assistant` preset picks the model and holds the system prompt, including scope, refusals,
  instructions to treat lookup results as data, the Peticiones redirect and the calendar date from `hoy`. The app sends
  no system message. `useAssistantChat` lazily imports `app/utils/lazy/assistant-sdk.ts` on first send (it statically
  re-exports only `Chat` and `DefaultChatTransport`: a dynamic `import('ai')` ships the whole package, 159 KiB gzip
  instead of 36.5; the subfolder keeps it out of Nuxt's auto-imports), navigates to the thread immediately
  and keeps the `Chat` instances and per-thread UI state in module maps. Direct visits to stored chats render in SSR
  with `Cache-Control: private, no-store`. Markdown loads on the client without the chat SDK
  (`marked` and `dompurify` only through `app/utils/markdown.ts`, `shiki` only through `app/utils/code-highlight.ts`, all
  with `import()`). **Chats are private per session**: the session epoch clears the maps, `signOut` and the 401/403
  handler call `resetAssistantChats()`, deleting a chat calls `dropAssistantChat(id)`, and «Recientes» and the ratings
  keep an `owner` epoch in their `useState` (another session reads them as empty and reloads; late responses of the
  previous session are dropped). In the mobile sheet «Recientes» does not scroll on its own (the sheet's body does), or
  the row menu would be clipped. **Dev QA**: a `.env.development` with an OpenRouter key makes every send a real, paid
  call; mock `POST /api/asistente/chat` with `page.route` in browser QA. The stub supports `consulta`, `razonamiento`, `asistente-falla`, `sin-credito`,
  `clave-rechazada` and `falla-una-vez`, with `assistantDelayMs` for streamed chunks and `assistantText` to choose the
  reply (hostile Markdown for the sanitizer e2e). `assistantCalls()` exposes the recorded model calls, with `toolContent`
  (what the model read from the lookups). **Optional web search** (group 8, migration `0023` adds `web_search` on
  `assistant_messages`): `buscarEnWeb` (`ASSISTANT_WEB_SEARCH_TOOL` in `shared/constants/assistant.ts`) is isolated in
  `server/ai/assistant/web-search.ts` (`exa-js`, 15 s timeout, strict empty input schema, shared serial five-call cap
  with the Cloudy lookups). It receives only the authorized current message text and a fixed objective — never history
  or model arguments — and returns up to 20 HTTPS sources without credentials (`assistantSourceUrl`). An empty
  `NUXT_EXA_APIKEY` disables search (forged `webSearch: true` sends return 503 `web_search_not_configured` before DB
  writes, while ordinary chat still works). In e2e, `NUXT_EXA_BASE_URL` points at the stub, which adds scenarios
  `web` (returns a valid source and an unsafe link the UI must drop) and `web-falla` (500 on `/search`);
  `searchCalls()` exposes recorded Exa requests. `E2E_BUILD=1` (set by the e2e global setup) builds with hidden source maps so
  `performance.spec.ts` can tell which packages each chunk holds. `test/nuxt/assistant-chat.spec.ts` mocks `@ai-sdk/vue` and `ai` with a fake `Chat`.
- Regle: `useRegleSchema` only exposes `$validate`/`$pending` at the root (fields keep `$touch`, `$reset`, `$errors`). The plugin
  `@regle/nuxt` registers loads normally, so Regle travels in the shared entry chunk of every route (heaviest route ≈ 158 KiB gzip).
  `zod/mini` keeps the Regle + zod code small.
- The Neon auth client also normalizes `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` (sign-up, 422) to `validation_failed` and
  `INVALID_PASSWORD` (change password, 400) to `invalid_credentials`; `useAuthClient` maps both back to Better Auth's codes.
- `useFetch` shares its data by key and `refresh()` runs the *first* instance's options: state every instance must see
  lives in `useState`, not in a local ref.
- Nitro's `event.waitUntil` is not wired on Vercel Node: background work uses `waitUntil` from
  `@vercel/functions`, only through `server/utils/background.ts`.
- HEIC → JPEG: only Safari decodes HEIC, so every upload path (staff `useUploader`, guest
  `useGuestSubmission`) **converts a HEIC to JPEG in the browser and uploads the JPEG instead** (`IMG_0001.heic` →
  `IMG_0001.jpg`, a normal JPEG with a normal thumbnail); the HEIC is not stored. Conversion runs before the ticket is
  requested (queue row shows «Preparando…», then the new name and size); a retry reuses the converted file. Rules:
  `shared/constants/heic.ts` (`isHeicConvertible`: HEIC ≤ `MAX_HEIC_CONVERSION_BYTES` = 5 MB; JPEG output ≤ 5 MB, quality
  0.85 → 0.7). If the HEIC is bigger, or conversion fails, the original HEIC is uploaded as-is (never block an upload).
  `heic-to` only works in the browser: load it with a dynamic `import()`, only from `app/utils/heic-to-jpeg.ts`
  (`architecture.spec.ts`). `shouldConvertHeic(file)` is the gate: on an Apple device (`isAppleDevice()` → pure
  `isApplePlatform` in `shared/device.ts`, UA table in `test/unit/device.spec.ts`) the extension is enough; elsewhere the
  `ftyp` brand (`hasHeicBrand`) is checked first, so a HEIC that reached Windows/Android still converts. The server needs
  nothing special: a converted file is just a JPEG.
  **Legacy copies**: HEICs uploaded before this kept a JPEG companion copy (`textsrc/<id>.jpg`, column `preview_key`,
  renamed from `text_source_key` in migration `0012`). Nothing writes it any more, but it is still read: the Peticiones transcription sends it to the model instead of the HEIC (`photoSource`), `FileItem.hasPreview`,
  `GET /api/files/:id/preview` (302) and `FilePreview` show old HEICs through it, approval carries it from
  `guest_submission_files` to `files`, and trash purge / reject / the daily cron delete it with the original. The bucket
  prefix `textsrc/` is kept (no `CopyObject` in Neon Object Storage). e2e (`files.spec.ts`) uploads
  `test/fixtures/files/nota.heic` from Chromium and checks it is stored as `nota.jpg` with a thumbnail and a decoded preview.
- Nitro auto-imports everything under `server/utils/**`, subfolders included. Code that must stay behind a boundary
  (the AI layer) lives outside it in `server/ai/` and is imported explicitly as `#server/ai`, only from
  `server/utils/prayer-images.ts` (generation) and `server/utils/prayer-transcripts.ts` (reading); `test/unit/architecture.spec.ts` enforces it.
- `scripts/storage-setup*` accepts an optional `CORS_EXTRA_ORIGINS` (comma-separated `https://` origins, or
  `http://localhost:*`) to add a preview alias without dropping the site domain.
- Routes: guests send files at `/upload` (public, one step); the old `/enviar` link 301-redirects there via
  `routeRules`. The team's queue is `/solicitudes` (the old `/pendientes` 301-redirects there too). The dashboard's
  "Copiar enlace para invitados" copies `/upload`.
- `Permissions-Policy` opens only `camera=(self)` (guest camera); everything else stays `()`.
  `getUserMedia` needs a secure context: from a phone in dev use an HTTPS tunnel. `test/e2e/camera.spec.ts` uses
  Chromium's `--use-fake-ui-for-media-stream` / `--use-fake-device-for-media-stream` and forces `(pointer: coarse)`.
- YouTube: download jobs live **only** in the `cloudy-api` service (in memory, files for 30 min); the browser
  creates them, polls every 2.5 s and chains batches of `YOUTUBE_MAX_BATCH` one at a time (`useYoutubeDownloads`). The tray
  survives navigation but not a reload. The service (`cloudy-api`, on Railway) can be asleep, restarting or redeploying: `/api/youtube/health` wakes it and the banner retries
  every 5 s. The player is YouTube's official embed (`youtube-nocookie.com/embed/<id>`, `YoutubePlayer`): a thumbnail until Play,
  then the app-wide iframe of `useYoutubePlayback` (no 720p copy, no cloudy-api job; `preconnect` on hover/focus; see "Continuous playback"). The external player window is a Cloudy page
  (`/youtube/<id>/ventana`) that autoplays the same embed. Cloudy sets no CSP, so no `frame-src` is needed. E2E run against `test/e2e/setup/cloudy-api-stub.ts` (scenario video IDs
  such as `okShortVid1`, `privateVid1`, `tooLongVid1`, `lowResVid01`; `setCloudyStubState('asleep')`) and serve `i.ytimg.com`
  thumbnails from a fixture with `routeYoutubeThumbnails(page)` and the embed iframe from a local page with `routeYoutubeEmbed(page)`.
- cloudy-api routes: the service exposes **unversioned** routes under `/api` (`/api/videos/{id}`, `/api/jobs`, `/api/jobs/{id}`,
  `/api/jobs/{id}/file`, `/api/lyrics/extract`, `/api/lyrics/pptx`, `/api/lyrics/pptx/batch`) and `/healthz` at the root; the old `/v1/*` and `/v2/*` answer 404.
  `NUXT_CLOUDY_API_URL` is just the origin (no `/v1` suffix). There is a single download engine (pytubefix): `server/utils/cloudy-api.ts`
  never retries on another prefix and the browser never re-creates failed videos by itself (no `engine` field, no `?engine=`). When the
  service answers a 5xx **with** `detail.code` on a probe or a job creation, the server answers **502**
  `data: { code: 'service_failed', cause: 'botCheck' | 'failed' }`; a 5xx without code (or on polling/cancelling) is the usual **503**
  `waking`. Clients turn `service_failed` into copy with `serviceFailureMessage()` (`app/utils/youtube.ts`), because `serverMessage()`
  ignores the server text on a 5xx. Logs carry only call, status and code (`[cloudy-api] create → 502 (bot_check)`). E2E stub: every
  route lives under `/api`; scenario IDs `botCheckVd1` (502 `bot_check` on probe/create) and `itemBotChk1` (fails inside the job);
  `cloudyStubCalls()` returns `jobsCreated`, `createAttempts` and `probes` as counts.
- YouTube → drive: "Guardar en el drive" (`useYoutubeDriveImport`) moves the file **through the browser** (job in cloudy-api → `fetch` of the signed
  `downloadUrl` → the normal upload flow to the drive root), so the service's `ALLOWED_ORIGINS` must include the Cloudy origin (the e2e stub sends `access-control-allow-origin: *`).
  Files over `MAX_FILE_SIZE` (100 MB) are refused; `POST /api/uploads/:id/complete` takes an optional `source` that tags the `file.upload` activity (no new enum value).
  The action is offered on the video page, the history card menu, the selection bar and each playlist card's ⋯ menu. One video uploads directly;
  several (selection or playlist) open `YoutubeDriveDialog` (checkboxes, all ticked) first. `startMany` queues them and they run **one at a time** (each file is
  buffered whole in the browser): the queue is driven by the `youtube-drive-imports` state itself (`pump`), not by module variables, so it can't leak between
  tests or stay stuck behind a hung import. Each import also has an `AbortController` (a module map, not state): API calls time out (`YOUTUBE_IMPORT_REQUEST_MS`), a download or upload with no progress for `YOUTUBE_IMPORT_STALL_MS` is aborted ("La conexión se quedó sin respuesta"), and the tray's **Cancelar** aborts a running import (or drops a queued one) so the queue keeps moving; the service job is always released. Progress lives in a "Guardar en el drive" section of `YoutubeDownloadTray` (the layout mounts the tray for downloads **or** imports).
- YouTube → soundboard (change `youtube-soundboard-import`, browser only: no server, schema or env change): «Mover a soundboard» on `/youtube/<id>`
  (`YoutubeVideoMeta`, disabled with the block reason when the video is not downloadable) opens `LazyYoutubeSoundboardDialog` (behind `v-if`, owned by the
  page): name prefilled with the title cut to `SOUND_NAME_MAX`, category with a `<datalist>` from **one** `useApi()` GET of `/api/soundboard/sonidos` per
  opening (`{ items }`; never the `soundboard-sounds` key), `soundUploadSchema`, and a full-board notice that disables confirming (a failed fetch skips
  both). Nothing is requested until the person confirms. `useYoutubeSoundboardImport` then runs `queued → preparing → downloading → measuring → uploading →
  saving → done | error`: an `mp3` job and the signed download through `app/utils/youtube-transfer.ts` (shared with «Guardar en el drive»: `prepareYoutubeJob`,
  `downloadYoutubeFile`, `releaseYoutubeJob`, `withSignal`, `watchdog`, `TransferError` / `TransferCancelled`; each caller passes its own texts, and a failed
  job creation carries the HTTP `status` so a 401/403 reads as the session, not the video), so the **100 MB** `MAX_FILE_SIZE` cap of browser transfers stays (not the
  250 MB of audio uploads); then `measureAudioDuration` + `soundFileProblem` **before any upload** (unreadable or empty, over 2 h, or ≤ 30 s over 10 MB → nothing is
  uploaded); then `POST /api/soundboard/carpeta`, `/api/uploads` with `withThumbnail: false`, the PUT, and `complete` with `source: { videoId, format: 'mp3' }` (the
  `file.upload` activity says YouTube, not `'soundboard'`; `registerSound` does not look at the source); then `POST /api/soundboard/sonidos`. The stage is `saving` as
  soon as the PUT ends, and from there «Cancelar» is not offered. State lives in `useState('youtube-soundboard-imports')` by video id (one import per video; a second
  `start` returns `false`), `AbortController`s and the uploaded-but-unregistered `{ fileId, durationMs }` in module maps, and its own one-at-a-time `pump`,
  independent of the drive queue. **Registration follows the Soundboard rules**: a coded 409 (`sound_invalid`, `soundboard_full`) discards the audio at once and
  «Reintentar» repeats the whole import (`retry: 'all'`); a code-less failure (network, timeout, 5xx) keeps the file and «Reintentar» **only registers again**
  (`retry: 'register'`, no new job or PUT; the server is idempotent); «Descartar» always goes through `POST /api/soundboard/sonidos/descartar` and, on
  `registered: true`, keeps the sound and toasts `keptAfterAll`; never `DELETE /api/files/:id`. A 401/403 ends with `messages.common.sessionChanged` and no retry.
  A `beforeunload` listener (module-level, synced on every state write) is on only while an import is active. Progress shows in the dialog, in a status line of
  `YoutubeVideoMeta` and in a «Mover a soundboard» section of `YoutubeDownloadTray` (`YoutubeSoundboardImportRow`; `AppShell` mounts the tray for downloads, drive
  imports **or** soundboard imports). Reopening the dialog on a finished import dismisses it and shows the form again. The success toast is also painted inside the
  open dialog, so e2e scope the result to `[data-view="progress"]`. E2E stub ids (`SOUNDBOARD_IMPORT_VIDEOS` in `test/e2e/setup/constants.ts`): `longAudVid1` (40 s MP3),
  `badAudVid01` (not an audio), `bigAudVid01` (announces 150 MB); `botCheckVd1` fails on the probe, so the page never shows the action: use `itemBotChk1`.
  `YT_SOUND_SHOTS=1` saves screenshots.
- Page frame (change `dashboard-page-layout`): every dashboard page renders `ui/DashboardPage.vue` as its root (in `FileExplorer` and
  `WorkDayForm` for the pages that delegate to them), which owns the only `<h1>`, the description, the `#back` / `#actions` slots, the
  spacing (`gap`: `sm` | `md` | `lg` | `xl`), the width inside `<main>` (`width`: `narrow` = `max-w-2xl`, `form` = `max-w-5xl`, `fluid` for the
  `calendar` layout) and the tab title (`<title> · Cloudy`, or `headTitle`). With no `title` it takes the label **and** description of the
  active section from `navItems` (`useCurrentNavItem`, same rule as the side menu's highlight); with its own `title` it never inherits the
  section description. `title=""` or `hideTitle` keeps the `<h1>` for screen readers only (`sr-only`; the section label when empty): detail
  pages use it while their data loads, and `/youtube/<id>` and `/archivos/ver/<id>` always (their visible name sits under the player / in the
  side card, and a header title above the instantly visible player would shift it when the data arrives). Never write a page `h1`, root
  `flex flex-col gap-*` or `useHead` title by hand; exactly one `h1` per page (e2e query headings by name, and Playwright's strict mode fails
  on two matches, so a visible copy of the `h1` text is not a heading: `aria-hidden` under the YouTube player).
- Multi-select (Archivos, Usuarios): selection is a `string[]` of ids (`v-model:selected` on `FileGrid`/`FileList`; a local ref in
  `usuarios.vue`) that is pruned to what is on screen and cleared when the folder, search, type filter or page changes. Checkboxes
  are always visible inside a `size-11` label with an `aria-label` naming the item. Their look is the theme default, taken from the
  Peticiones card (`app/assets/css/globals.css`): write `checkbox checkbox-primary` and nothing else, since the theme already makes them
  round, primary-coloured and filled with `base-100` when unchecked, so they read on photos and thumbnails without a backing chip
  (`bg-base-100/80`) or per-use `bg-*` overrides. A selectable **card** marks its selected state with `border-primary ring-2 ring-primary`
  (rows use `bg-primary/10`; a pending account keeps its warning border or row tint), never with a border colour alone (hover/focus already use `border-primary`). The fixed bar is `ui/SelectionBar.vue` (count in
  `role="status"`, "Limpiar"); `FilesSelectionBar` and `UsersSelectionBar` only add their actions. Every selection
  bar (this one, `YoutubeSelectionBar`, `SongSelectionBar`, `PrayerSelectionBar`) sits above the floating navigation bar and **the three** trays, which can be open on any dashboard page:
  `bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+var(--audio-tray-h,0px)+0.5rem)]` below `lg` (the Canciones tray stacks on the YouTube one and the playback tray `MediaTray` on both, `z-40`
  over the bar's `z-30`), then `lg:bottom-4 lg:right-[26rem]` beside them (see "Mobile navigation" below for the whole stack); write the full class literal (Tailwind only sees whole names).
  The padding under the content is set by `AppShell` with `--selection-bar-h`, which each bar publishes (`useSelectionBarInset`: its measured height,
  removed on unmount); pages never write `pb-*` for it. Below `lg` it is added on top of the bar and trays; from `lg` the larger of trays and bar wins. Bulk endpoints never fail the whole request for one
  item: `POST /api/items/trash` (editor; ≤ 100 ids; one `db.batch`; `{ trashed, skipped }`) reuses `trashFileOps`/`trashFolderOps`
  from the single `DELETE`s, and `POST /api/users/batch` (admin; ≤ 20 ids; `disable` | `remove` | `role`) runs `adminLock()` plus one
  `guardedProfileUpdate` per account in order, so the last-admin guard sees earlier changes of the same batch; it answers
  `{ updated, skipped: [{ id, reason: 'last_admin' | 'not_found' | 'unchanged' }] }` and logs activity only for accounts that changed.
  Confirmation, toast and self-warnings live in `useItemActions().trashMany` and `useUserAdmin().bulk`.
- `useFetch`/`useApiFetch` errors are `NuxtError`s (`statusCode`, and the server's JSON body in `data`), not ofetch `FetchError`s:
  read `error.value.statusCode` / `error.value.data.data.code`. And `serverMessage(error, fallback, byStatus)` only uses
  `byStatus` for 4xx: name a 503 explicitly (e.g. `messages.youtube.service.waking`).
- Canciones: a pasted Letras.com link is validated by `parseLetrasUrl` (`shared/validation/songs.ts`, the server-side SSRF guard) and
  normalized to `https://letras.com/<artist>/<song>` (`songs.source_url` is UNIQUE). Only a **new** link or **Volver a obtener la letra** asks `cloudy-api`
  for the lyrics (change `lyrics-extraction-cloudy-api`; there is no Apify, no per-song cost and no HTML parsing on our side any more):
  `extractLyrics(url)` in `server/utils/cloudy-api.ts` calls `POST /api/lyrics/extract { url }` (`CLOUDY_API_TIMEOUTS.lyrics` = 30 s; the service gives up
  on Letras.com after 20 s) and returns `{ title, artist, stanzas }`. It validates `stanzas` (a 200 off contract is `misconfigured`, logged as
  `[cloudy-api] lyrics → shape`), falls back to `titleFromUrl` when the page states no title, and still runs `assertLyricsWithinLimits` (the service
  enforces 300 lines, not the 500 000 characters of rebuilt HTML). Errors are chosen by `detail.code`, never by the message: `song_not_found` /
  `lyrics_not_found` → `no_lyrics` (Letras.com redirects a nonexistent song link to a **different** song with `200`; the service detects it and answers
  `song_not_found`), `lyrics_too_long`, `upstream_rate_limited` → `busy`, the other coded 5xx (`upstream_*`, `extraction_failed`) → `fetch_failed`,
  `unauthorized` or a code-less 403/404 (the deployed service lacks the route) → `misconfigured`, link/validation rejections → `invalid`, and a network
  failure, timeout or code-less 5xx (Railway asleep) → `waking`. The `quota` code no longer exists and the old `crawl_failed` / `crawled` /
  `saveCrawledSong` are `fetch_failed` / `SongFetchResult.fetched` / `saveFetchedSong` (`architecture.spec.ts` rejects any `crawl` in `app/`, `server/`,
  `shared/`). **Copy by service**: `SONG_ERROR_MESSAGES` (lyrics) says «servicio de letras», `SONG_SERVICE_MESSAGES` (presentations) «servicio de
  presentaciones»; the browser shows the text of the code on a 5xx, so presentation composables pass `SONG_PRESENTATION_ERROR_MESSAGES` to
  `songErrorMessage` (4th argument) or a sleeping service would be named wrong. A failed fetch or refresh writes nothing. Lyrics are
  stored as `string[][]` (stanzas → lines), **never HTML**; `lyricsToHtml` rebuilds escaped HTML for the service on every generation and the UI shows
  plain text (no `v-html`). The `.pptx` (tens of KB) goes through `POST /api/songs/[id]/pptx` because the service key cannot leave the server: it is
  the **only** bounded exception to "never stream binaries through server functions"; presentations are not stored. Font colour is fixed white
  (`SONG_FONT_COLOR`). The browser generates presentations **one at a time** (`useSongPresentations`, queue in `useState('songs-presentations')`
  driven by `pump`; `AbortController`s and `objectURL`s in module maps; `$api` has no `.raw`, so headers are read in `onResponse`, and a `Blob`
  error body is parsed back into `response._data`). Functions run up to 120 s (`nitro.vercel.functions.maxDuration`); a `504` counts as transient.
  The daily cleanup deletes songs out of the history, in no collection and unchanged for 30 days. E2E run against the `cloudy-api` stub: its
  `POST /api/lyrics/extract` picks the scenario from the link's last segment (`LYRICS_SCENARIOS` in `test/e2e/setup/constants.ts`: `sin-letra` → 422
  `lyrics_not_found`, `muy-larga` → 422 `lyrics_too_long`, `redirige` → 404 `song_not_found`, `fallo-del-run` → 502 `upstream_unavailable`, `ocupado` →
  503 `upstream_rate_limited`, `con-tildes`; `letrasUrl(slug)`; the real song comes from `test/e2e/setup/letras-song.json`) and records each link in
  `cloudyStubCalls().lyricsExtracts`, and its `POST /api/lyrics/pptx` picks it from the title (containing `vacia`, `demasiado larga`, `respaldo`).
- Peticiones: the grid lists **approved** guest images (`files ⋈ guest_submissions`, `status = 'approved'`) **not yet used** in a saved image, ordered and filtered by `guest_submissions.reviewed_at`
  (approval date), keyset cursor, 12 per page; guest photos have **no thumbnail**, so each card sets `src` only when it enters the viewport. The card shows sender, dates and note only
  (the transcript is shown in the review modal, see "Review before generating" below). `POST /api/peticiones/imagenes` takes `{ fileIds }` (1–4 distinct UUIDs); the server re-checks that each id
  is still a visible approved image (`409 request_unavailable`) and has a **verified** transcript (`409 transcript_unverified`, `data.ids`), fixes the order `(reviewed_at, created_at, id)` and sends the model the template plus those texts. It
  uploads the generated image to the bucket with `putObject` (`key('peticiones/<id>.<ext>')`, capped at `PRAYER_IMAGE_MAX_BYTES` = 4 000 000), inserts its `prayer_images` row and
  answers **201** with `PrayerGeneratedImage` JSON (no binary in the response); if the insert fails the object is deleted and it answers `502 save_failed`. The call goes
  through the existing OpenRouter client with the preset `@preset/pray-requests-image-generation` + `extraBody.modalities = ['image','text']`; the image arrives in `result.files`. The template
  is `server/assets/peticiones/plantilla.jpg` (Nitro `serverAssets`, `assets:peticiones`): replace the file and redeploy to change it. Only `server/utils/prayer-images.ts` imports `#server/ai`
  for this use case (and only `prayer-transcripts.ts` for reading). The browser generates **2 images at a time** (`usePrayerImages`, state in `useState('prayer-images')`, `AbortController`s in a module map; no blobs or objectURLs): a saved
  image leaves the queue and is prepended to the history through `useState(PRAYER_HISTORY_ADDED_KEY)`; only queued/running/failed/canceled items stay in the queue, and the leave guard only
  counts queued/running. **History and collections**: the page has three sections in this order: the approved requests as **one horizontally scrolling row** (`PrayerGrid`:
  `overflow-x-auto snap-x`, cards `w-72 sm:w-80`, the infinite-scroll sentinel at the end of the row observed with the row as root, «Cargar más» for keyboard, ‹ › buttons from `sm`;
  `PrayerCard :scroll-root` loads each photo near the row's edge), `PrayerCollectionRow` (SSR, fixed min height), and `LazyPrayerHistory hydrate-on-idle` (`#historial`,
  `usePrayerHistory`, `server: false`, keyset of 12, 4 states, the running queue on top; not `hydrate-on-visible`: the queue must be live when «Generar» scrolls there). The row never
  grows downward, so it does not push the sections below (the old `PrayerGrid :auto-load` pinning was removed). History endpoints: `GET /api/peticiones/imagenes`,
  `GET …/imagenes/:id/content` (302 presigned; `?download=1` → `peticiones-AAAA-MM-DD-<6 of id>.<ext>`, UTC date) and `DELETE …/imagenes/:id` (author or admin, `prayers.moderate`;
  row first, then object). Collections mirror `songs/collections` under `/api/peticiones/colecciones/**` (no «Generar»; deleting a collection keeps its images). All their SQL lives in
  `server/utils/prayer-gallery.ts` and `server/utils/prayer-collections.ts` (endpoints never touch drizzle; `architecture.spec.ts`). Retention: the daily cron (step 7) deletes, in batches of
  500, images older than `PRAYER_IMAGE_RETENTION_DAYS` (30) that are in **no** collection (rows, then objects); collections are what the team keeps. Downloads are plain links (no blobs).
  Limit: 60 generations per hour per person (`peticiones-img:<userId>`).
  **Review before generating**: «Generar imágenes» on `PrayerSelectionBar` creates nothing: it opens `LazyPrayerReviewDialog` (behind `v-if`, so the route's JS
  budget is untouched) with the selected requests in image order. `usePrayerReview` (state in `useState('prayer-review')` by file id, one `AbortController` per
  opening in a module variable) does **one** `GET /api/peticiones/transcripciones?ids=…` (1–40) and then reads the photos with no stored transcript **up to
  `PRAYER_TRANSCRIPT_CONCURRENCY` (4) at a time, started in image order** (`POST …/transcripciones/:fileId/lectura { force? }`; change
  `peticiones-lectura-paralela`, browser only, no server change): a slot belongs to the HTTP request (a module `inFlight` set, replaced on each opening),
  not to the card, so «Escribir a mano» on a card being read frees nothing until its call ends, and `reload()` never starts a second call for an id still
  in flight; each read's `finally` frees its slot and pumps again; completion order is arbitrary. Closing the dialog aborts every read in flight. Per card: `waiting` | `reading` | `draft` | `verified` |
  `empty` (the model found no text) | `failed`. «Guardar y verificar» and the «Verificada» checkbox go through `PATCH …/transcripciones/:fileId { text, verified }`
  (ticking the box on a card with unsaved edits saves what is on screen); «Escribir a mano» only changes the card (the row is created on save); «Volver a leer»
  confirms and reads with `force`. `quota_exceeded` / `not_configured` stop the reads for every photo not yet started (reads already in flight finish and keep
  their result, so up to 4 calls can be sent before the error is seen; banner «avisa a un administrador», hand-writing still works); `unreadable_image` (a HEIC with no JPEG copy) offers hand-writing or «Quitar de la selección». The dialog's own **Generar imágenes** is disabled, with the
  reason in a live region, until every card is verified and nothing is unsaved; only then the page creates the generation (below). Dirty text asks through `useConfirm`
  before switching card or closing. The text box takes most of the space: the active photo is hidden until «Ver imagen» (one choice for the whole dialog; `inert`
  while hidden). Transcripts live in **`prayer_transcripts`** (migration `0014`: one row per `files.id`, `ON DELETE CASCADE`, so purging the photo
  deletes it and no cron step is needed; `status` `draft` | `verified`, `origin` `model` | `manual`, `verified_by`/`verified_at`, text ≤ `PRAYER_TEXT_MAX_LENGTH` = 1000;
  the modal hints above `PRAYER_LONG_TEXT_CHARS` = 600 with `isLongText`), shared by the whole team. All their SQL and the read flow live in
  `server/utils/prayer-transcripts.ts` (`architecture.spec.ts`): a read with a stored row and no `force` returns it **without calling the model** (a double click or a
  second editor costs nothing), and without `force` it never overwrites what someone saved meanwhile (`ON CONFLICT DO NOTHING`). `photoSource` (there) picks the legacy
  HEIC's JPEG copy (`preview_key`) first, else the original if it is JPEG/PNG/WebP/GIF, and a HEIC with no copy fails as **`422 unreadable_image`** (no server-side HEIC
  decoding). The photo gets a `presignGet` URL of 300 s and goes to the model as a URL; **no photo bytes pass through the function**: both model resolvers wrap the model
  with `wrapLanguageModel` + `overrideSupportedUrls` (any `https://`), because `@openrouter/ai-sdk-provider` only forwards URLs ending in an image extension and guest
  keys have none. `transcribePrayerPhoto` (`server/ai/prayer-transcript/`) makes one `generateText` call with `Output.object` (`{ hasText, text }`), 30 s per attempt,
  one retry, 45 s cap, and never throws. **Bounded output**: the text is capped at `PRAYER_TEXT_MAX_LENGTH` and the call carries
  `maxOutputTokens` (`PRAYER_TRANSCRIPT_MAX_OUTPUT_TOKENS` = 1200, in `schemas.ts`; raise it if reads come back cut, e.g. with a reasoning model). A longer
  answer, or one cut by the token cap, is **not truncated silently**: it fails as `invalid_output` («Volver a leer» / «Escribir a mano») and nothing is stored;
  `hasText: false` still forces an empty text. The cap is validated on our side (`jsonSchema(…, { validate })` over the zod schema) and stated in the field
  description, but **not sent as `maxLength`**: the provider asks for `json_schema` with `strict: true` and some models reject the whole call on keywords they
  do not support. Reads have **no Cloudy rate limit** (team decision: OpenRouter credit is the only brake); the 60-per-hour limit on image
  generation stays. **Text-only generation**: the generation endpoints still take only ids; `createPrayerGeneration` and `createPrayerImage` load the verified texts
  themselves at the moment they run (a text re-saved while its image was queued is the one used) and answer **`409 transcript_unverified`** (`data.ids`, not retryable in
  the queue, zero provider calls) if any is missing, in draft or blank. The image model gets the template and one `<peticion>…</peticion>` text block per request, in
  order, and **no guest photo**; the provider never gets names, notes, IPs or ids, and logs carry only codes (`[prayer-image] …`, `[prayer-transcript] …`).
  **Template by signed URL**: the template no longer travels as ~935 KB of base64 in every call. `server/utils/prayer-template.ts` (the only place that knows the
  asset; it never touches the database or a guest photo, `architecture.spec.ts`) memoises it per instance, uploads it **once** to `peticiones/plantilla-<sha256:16>.jpg`
  (`head`, then `putObject`; a new template gets a new key and the cron never deletes these), and signs a 300 s GET URL that `generatePrayerImage` receives as
  `template: URL`. If storage fails or the URL is not https, the bytes are sent as before (`[prayer-image] template_url_failed`), so there is no new failure mode. The
  call also carries `image_config` (`aspect_ratio` read from the template's JPEG header with `jpegSize`/`nearestAspectRatio` in `shared/jpeg.ts`, `image_size: '1K'`)
  through `providerOptions.openrouter`; a model that does not support it ignores it. Every call logs one `console.info` line with numbers and codes only:
  `[prayer-image] call status=ok|failed ms=… template=url|bytes:…KB texts=… out=…KB`. `maxRetries` stays 1 (the AI SDK never retries a 402 or another 4xx). Transcript text
  is untrusted input: it only reaches the prompt and is rendered as plain text (never `v-html`). A key or preset that OpenRouter rejects (401/403/404, e.g. 401 «User not
  found.» for a deleted key) comes back from `#server/ai` as `rejected` and reaches the browser as **503 `not_configured`** (no «Reintentar»), logged as
  `[prayer-image] not_configured (OpenRouter rejected the key or preset)` (same for `[prayer-transcript]`). Both presets' **system prompts live in OpenRouter**: the
  transcription one says "copy the text verbatim, keep line breaks, say when nothing is legible"; the generation one must say the text arrives in the message between
  `<peticion>` marks (it used to say "read the photos": edit it together with the deploy). Errors share `prayerError` (`server/utils/prayer-errors.ts`). `prayer_images`
  still keeps only `file_ids`; the history cards have **no** «Generar de nuevo» (it lives on the generation page, see below); search covers sender name and note only.
  **Used requests** (change `peticiones-usadas-y-regenerar`, migration `0017`): `prayer_request_usage` (one row per `files.id`, `ON DELETE CASCADE`, no cron step,
  backfilled from `prayer_images`) marks every request that went into a **saved** image. `savePrayerImage` writes the image row and the usage rows in **one
  `db.batch`** (`INSERT … SELECT FROM files … ON CONFLICT DO NOTHING`, so a photo purged meanwhile is skipped); failed or cancelled images mark nothing. Only
  `listPrayerRequests` hides used requests (`NOT EXISTS`); `visible()` / `loadEligibleRequests`, transcripts and generations still accept them. Deleting or
  purging an image does **not** bring its requests back. In the browser, `usePrayerImages` appends the ids of each saved image to
  `useState(PRAYER_REQUESTS_USED_KEY)` and `/peticiones` filters them out at once, even from a list loaded earlier. The usage SQL lives only in
  `prayer-gallery.ts` (write) and `prayer-requests.ts` (read) (`architecture.spec.ts`).
  Filters live in `usePrayerFilters` (search debounced 300 ms, cleared instantly; approval-date presets in
  the browser's local day sent as ISO instants, `to` exclusive). E2E run against the OpenRouter stub (`test/e2e/setup/openrouter-stub.ts`), which serves both use cases and
  never downloads a photo: a **read** is recognised by its preset, answered with the structured JSON («Texto leído N», or `transcriptText`) and recorded in
  `transcriptCalls()` (model, `photo` URL, `images`, `structured`, prompt, `text`, status); a **generation** is recognised by its preset or `modalities`, answered with
  `message.images` (a PNG fixture) and recorded in `prayerCalls()` (model, modalities, `template`, `templateKind` (`url` = the signed copy, `bytes` = the base64 fallback), `imageConfig`, `texts`, `photos` (must be empty), prompt). Any other call gets a 400.
  Scenarios are set per test with `setStubMode({ scenario, match, transcriptDelayMs, transcriptText })` (`match`: only reads whose photo URL contains it, e.g. a file id, and
  generations with a text containing it): `sin-credito` (402) and `clave-rechazada` (401 «User not found.») for both; `sin-imagen`, `lento`, `falla-una-vez` (fails the
  first **two** affected calls, because the AI SDK retries once by itself) for generation; `sin-texto` (`hasText: false`) and `lectura-falla` (500) for reads.
  `seedPrayerRequest` takes `previewKey` to fake a legacy HEIC copy and `seedPrayerTranscript` stores a verified (or draft) text without reading.
  **Generation page**: the review dialog's «Generar imágenes» first calls `POST /api/peticiones/generaciones { groups }` (1–10 groups of 1–4 ids; `409 request_unavailable`
  drops ids from the selection and the dialog; `409 transcript_unverified` refreshes the dialog), then enqueues the groups with the returned `generationId` and navigates to `/peticiones/generaciones/<id>` (the page moved to
  `app/pages/peticiones/index.vue`). `usePrayerLeaveGuard({ keep })` lets the queue pass between /peticiones and a generation without reset or warning; the
  destination page takes over the guard. `POST /api/peticiones/imagenes` takes an optional `generationId` (`fileIds` must be one of its groups:
  `404 generation_not_found`, `409 generation_mismatch`) and stores `prayer_images.generation_id` (migration `0013`, table `prayer_generations`; cron step 8 deletes
  empty generations older than 30 days). `GET /api/peticiones/generaciones/:id` matches each group to its newest image (`sameRequests`); groups with no image and
  not in the queue show «Sin terminar» + «Generar las faltantes». Each group also carries `requests` (its still-available photos, one extra query
  `loadGenerationRequests` that reads the group ids in the same statement, so the read is 3 parallel queries). **«Generar de nuevo»** (author of the image or
  admin, like deleting it; disabled with its reason while the slide has a queue item or when `requests.length < fileIds.length`) opens `LazyPrayerReviewDialog`
  (`submitLabel`, `removable: false`) with that slide's requests; its button asks `useConfirm` (danger) and then `regenerate(slide)` enqueues one image with
  `replaceImageId`. `POST /api/peticiones/imagenes { replaceImageId }` needs `generationId` (422); before spending credit
  `assertReplaceablePrayerImage` checks the target is in that generation with the same requests (`409 generation_mismatch`) and is the caller's or the
  caller is admin (403); a target already gone is fine. After saving, `removeReplacedPrayerImage` deletes row (collection items cascade) then object; a
  failure only logs `[prayer-image] replace_failed`. In the browser the slide keeps `state: 'ready'` with the old image under an overlay
  (`slide.replacing`: queued/running + «Cancelar»; failed/cancelled keep the old image with «Reintentar» / «Volver a poner en cola» / «Descartar»); the newest
  image (by `createdAt`) wins over the server's, and on success the replaced image leaves `PRAYER_HISTORY_ADDED_KEY` and the history and collections refresh.
  A replaced image already copied to the drive stays there. The page uses the generic `ui/Slideshow.vue` (+ `useSlideshow`: wrap-around, ← →, swipe, `?i=`)
  and saves to the drive through the browser (`usePrayerDriveSave`: `fetch(previewUrl)` → `/api/uploads` → PUT → `complete`, one at a time). SQL that touches
  `prayer_images` stays in `prayer-gallery.ts` (`architecture.spec.ts`); `prayer-generations.ts` only touches its own table.
  **Accepted LCP exception**: guest photos have no thumbnail, so the first card's photo is the LCP and can exceed 2.5 s on 4G. Only the first card
  renders its `src` in the SSR (`priority`, `fetchpriority="high"`) and the page adds a `preconnect` to the storage origin; `performance.spec.ts` asserts LCP for the card text
  (photos blocked), CLS and the 250 KB JS budget, and only reports the LCP with photos. Thumbnails were postponed by the team.
  **Dev QA**: a `.env.development` with an OpenRouter key makes opening the review dialog (reads) and «Generar» real, paid calls; mock
  `POST /api/peticiones/transcripciones/*/lectura` and `POST /api/peticiones/imagenes` with `page.route` in browser QA.
  **Agregar petición (manual request)**: the primary button on `/peticiones` (also in the empty state) opens `LazyPrayerManualDialog` (behind `v-if`: the route's JS
  budget is untouched), which reuses `GuestUploadForm` through optional props (`fixedName` read-only, `completeUrl`, `imagesOnly`, `hideDone`, `submitLabel`; it emits
  `busy` and the dialog does not close while uploading). On `done` the page refreshes the list and calls `PrayerGrid`'s exposed `scrollToStart()`: the new card is
  prepended and scroll anchoring would leave it off-screen to the left. The dialog's body scrolls, not its `modal-box` (a scrollable box is focusable and, being
  first, would take the dialog's initial focus instead of «Cerrar»). `useGuestSubmission` takes `completeUrl` and `imagesOnly`, `DropZone` takes `imagesOnly`. `/upload` passes
  none of them. Server: `POST /api/peticiones/manual` (`{ note?, files }`, editor, 60 per hour per person `peticiones-manual:<userId>`, images only → 415 with
  `checkPrayerPhoto` from `shared/validation/prayers.ts`) calls `createGuestSubmission` with `senderName` = the profile name (any name in the body is ignored; empty
  → local part of the e-mail) and `sender_key = manual:<userId>`; `POST /api/peticiones/manual/:id/complete` answers 404 unless the submission carries the caller's
  own manual key (it can never approve a guest's submission), runs `verifyGuestSubmission` (the checks of the guest `complete`, shared in
  `server/utils/guest-submissions.ts`, without marking anything ready) and `approveSubmission(…, { manual })` (`server/utils/submissions.ts`, shared with
  `POST /api/submissions/:id/approve`): **one batch** marks the files `ready`, approves the submission (`reviewed_by`, `reviewed_at`, `completed_at`) and inserts the
  `files` rows in the drive root. It is never "pending with ready files", so the pending queue and the pulse (`status = 'pending'`) never see it; it does show under
  «Aprobados» in Solicitudes, like any approved submission. Activity is `submission.approve` with `meta.manual = true` (no new enum value). No migration: the request is a
  normal `guest_submissions` + `files` pair, and an abandoned upload is cleaned by the daily cron like a guest's.
- Calendario (`/calendario`, change `calendario-dias-de-trabajo`): work days live in `work_days` + `work_day_slots` (1–6 ranges, one calendar event each) +
  `work_day_members` + `work_day_materials` (migration `0015`). `kind` has **no default** and the form starts with no kind chosen: nothing is assumed
  from the weekday (Wednesday/Sunday only show a hint, `usualWorkDay`). Dates (`AAAA-MM-DD`) and hours (`HH:MM`) are wall-clock, with no zone; the only
  zone is `CALENDAR_TIME_ZONE` (`America/Monterrey`), which decides what "today" is so the SSR (UTC on Vercel) and the browser ask for the same
  «Próximos días» range (`todayInCalendarZone`). Only admins write (`calendar.manage`); editors read.
  **Status is per shift** (change `calendario-evidencia-de-turnos`, migration `0016`): every range has `status`, `ended_at`, `ended_by` and
  `evidence_file_id`; `work_days.status` is still a stored column but **derived** (all shifts finished → finished; some started → in progress; else not
  started) by `dayStatusQuery`, the last statement of every batch that touches shifts. **Only a person assigned to the day** (`work_day_members`)
  changes status, **admins included** (an admin who is not assigned gets 403): the rule is `canSetWorkDayStatus` (`shared/permissions.ts`, per day, so
  not in the `can()` matrix) and the server enforces it inside the same `UPDATE` (`EXISTS` on the member row; nothing written → one read tells 404 from
  **403** `not_assigned`). `PATCH /api/calendario/:id/rangos/:slotId/estado { status: 'in_progress' | 'finished', fileId? }` (`setWorkSlotStatus`):
  `finished` needs the photo (**409** `evidence_required`), which must be a ready, visible image in the day's evidence folder, uploaded by the caller and
  not used by another shift (**409** `evidence_invalid`, checked in the same `UPDATE`); going back to `in_progress` keeps the photo.
  `PATCH /api/calendario/:id/estado { status: 'in_progress' }` (`startWorkDay`) starts every not-started shift (the edit form uses it); `finished` there is
  409 `evidence_required`. **Evidence**: `POST /api/calendario/:id/rangos/:slotId/evidencia` (assigned only, `ensureEvidenceFolder`) creates, once per day,
  a normal drive folder in the root named `<title> AAAA-MM-DD HHMM-HHMM` (`evidenceFolderName`: first start to last end, no colon, title sanitised and cut,
  ` (2)` on a taken name), stores it in `work_days.evidence_folder_id` (`ON DELETE SET NULL`; a trashed folder is replaced by a new one) and answers
  `{ folderId, fileName }` (`turno-HHMM-HHMM.jpg`); the browser then uploads with the normal `/api/uploads` flow (`WorkSlotEvidence.vue`, lazy: camera
  input with `capture="environment"` + gallery input, HEIC → JPEG, retry without re-uploading a photo that already arrived). No evidence table, no new
  bucket prefix. Reads join `files` only while the photo is visible: a finished shift with `evidence: null` shows «Evidencia no disponible», or «Sin
  evidencia (anterior al requisito)» when `endedAt` is null (shifts backfilled by `0016`). The UI changes status only in the detail dialog (per shift:
  «Iniciar», «Finalizar turno»); the list only shows the status and «x de y turnos finalizados». `POST /api/calendario` takes no status (a day is born
  «Sin iniciar»): the create form has no status field and the edit form shows it, enabled only for an assigned person (only «En proceso» can be picked).
  **Día activo**: `GET /api/realtime/pulse` also returns `activeWorkDays` (today in `CALENDAR_TIME_ZONE` with `status = 'in_progress'`, plus finished and
  total shifts; `activeWorkDaysQuery`, in the pulse's same batch, no names or photos) for every editor and admin; `usePulse` keeps it in
  `useState('pulse-active-days')` and `ActiveWorkDayBanner.vue` (in `AppShell`, under the top bar) lists it on every dashboard page. It appears after the
  first pulse, so with an active day the content moves down once (accepted). All SQL lives in `server/utils/work-days.ts` and
  `server/utils/work-day-materials.ts` (`architecture.spec.ts`): one `db.batch` per read (range = 3 queries, detail = 8) and, per write, one batch of
  checks and one of writes, so a day is never half written; an inactive member or missing material answers **409** (`member_unavailable` /
  `material_unavailable`, `data.ids`). `PATCH` replaces members and material but **keeps ranges by id** (`slots[].id`, sent by the form): a kept range keeps its status and photo, one without a
  known id is inserted as not started, a missing one is deleted; no drive file is ever deleted by it. Material is a **reference** (song collection, YouTube playlist or
  folder) with `ON DELETE CASCADE`; a folder in the trash is hidden and not counted. Past days are kept (no cron step).
  **SVAR**: `WorkCalendar.vue` is the only importer of `@svar-ui/*` and of its CSS (`@svar-ui/vue-calendar/all.css`, then
  `app/assets/css/svar-calendar-cloudy.css`, never in `nuxt.config.ts`), loaded as `<LazyWorkCalendar>` inside `<ClientOnly>` behind a skeleton that fills the same
  box (`--calendar-h`, see **Layout and pages** below; the component's root is `h-full`). Things that bite: pass **`:readonly="true"`** (the prop has no type: a bare `readonly` arrives as `''` and SVAR treats
  the calendar as editable); the toolbar is **ours** (`toolbar: null`) because SVAR's draws its icons with a font from its CDN, skipped by `:fonts="false"`;
  every change of `events` re-initialises SVAR from its `view`/`date` props, so both are `v-model`s owned by the page; SVAR opens events with the mouse only,
  so the event content is a `<button>` (`WorkCalendarEvent`, `provide`/`inject` with `OPEN_WORK_DAY`); the month's "+N more" is hard-coded English
  (`eventOverflow: 'expand'` avoids it); day/week grids default to 08–18 (we set 06, or the earliest range, to 24). Theme: Willow sets its variables on its
  own element, so overrides use `.cloudy-calendar .wx-willow-theme`, each `--wx-*` pointing at a daisyUI token (one theme for dark and light, no
  `WillowDark`). Month data is cached per month in `useState('work-calendar-months')` with the neighbours preloaded (`useWorkCalendar`); every write refetches
  the known months and the list. Component tests mock `@svar-ui/vue-calendar` and `@svar-ui/vue-core` (`test/nuxt/WorkCalendar.spec.ts`).
  **Layout and pages**: the dashboard frame (top bar or floating bottom bar, toast, side menu or mobile menu sheet, trays) lives in `app/components/app/AppShell.vue`; `layouts/dashboard.vue` is
  `<AppShell>` and `layouts/calendar.vue` is `<AppShell fluid>` (no `max-w-7xl`: the whole content column), used only by `/calendario`. That layout sets
  `--calendar-h: max(calc((100dvh - var(--app-header-h, 4rem) - var(--mobile-nav-h, 0px)) * 0.8), 28rem)` (80 % of the height left by the bar: the 4 rem top bar from `lg`, the floating bottom bar below it; computed from the viewport, so skeleton and calendar
  match without depending on a parent's height; on short screens the 28 rem minimum wins and the page scrolls). `app/pages/calendario/index.vue` has the top
  strip (title, the **Calendario / Lista** switch, «Agendar día» as a link) and one box of that height showing the calendar or, with `?vista=lista`, the SSR
  list **Próximos días** scrolling inside it (the switch uses `navigateTo(..., { replace: true })`); `?fecha=AAAA-MM-DD` (validated with `parseIsoDate`) sets the
  visible date, and the default is `useCalendarToday()` (same value in SSR and browser, so the «Agendar día» href hydrates cleanly). **The form is a page, not a
  dialog**: `/calendario/nuevo` (`?fecha=`) and `/calendario/[id]/editar` (admins only by `definePageMeta` roles, dashboard layout) render `WorkDayForm.vue`. It
  guards unsaved changes with a `router.beforeEach` registered while mounted (like `usePrayerLeaveGuard`, `useConfirm`) plus `beforeunload`, both off after a
  successful save, and then navigates to `/calendario?fecha=<day's date>`; «Cancelar» just navigates and lets the guard ask. The edit page fetches the day with
  its own key (`work-day-edit-<id>`, `server: false`) and mounts the form only once it arrived (the form reads its initial values once). The day's detail is
  still a lazy read-only dialog (`LazyWorkDayDetailDialog`); its «Editar» navigates. **Members selector**: the form picks
  members with `app/components/ui/PeopleMultiSelect.vue` (in-house, no dependency; `v-model` of ids, `options`, `max`, copy from
  `messages.calendar.members`): an APG combobox (`role="combobox"` input that keeps DOM focus + `aria-activedescendant`, list
  `role="listbox"` `aria-multiselectable`, rows `role="option"`; ↓/↑/Home/End, Enter toggles, Escape closes then clears, adding clears the
  typed text) that stays open while picking; chosen people are overlapped avatar buttons (`[data-avatar]`, «Quitar a <name>») above the
  field, their names always in a text line under it, and every change is announced in a hidden `role="status"`. One border
  (`[data-box]`) wraps avatars (`[data-chosen]`), field and names (`[data-names]`); both parts keep their height and show an empty
  message from `messages.calendar.members` when nobody is chosen, so the first pick shifts nothing (no `overflow-hidden`: the list
  opens outside the box). The overlap leaves
  ~28 px of exposed width per avatar (accepted: the list's 44 px rows also remove). The form keeps the fetch and its loading/error states.
  In component tests `mountSuspended` navigates to `/` unless given
  `route`, and a form left mounted with changes keeps its guard: always `unmount()`.
- Soundboard (`/soundboard`, change `soundboard`, migrations `0019` and `0020`): `sounds` (name 1–60, category 1–40, `file_id` UNIQUE → `files`
  `ON DELETE CASCADE`, `duration_ms` 1–7 200 000 (2 h; CHECK widened by `0020`) reported by the browser and used for display and to tell a «largo»), `sound_favorites` (PK `(user_id, sound_id)`),
  `sound_collections` (packs, name 1–60) + `sound_collection_items` (PK `(collection_id, sound_id)`, both FKs cascade). **The audio is a normal drive
  file** in a root folder «Soundboard» found by `folders.system_key = 'soundboard'` (partial unique index over live folders; `ensureSoundboardFolder`,
  `POST /api/soundboard/carpeta`, creates it on first use or when the old one is in the trash, ` (2)` on a taken name). Upload = the normal flow
  (`/api/uploads` → PUT → `complete` with `source: 'soundboard'`, which tags the `file.upload` activity, no new enum value) and then
  `POST /api/soundboard/sonidos`: `registerSound` checks in **one `INSERT … SELECT`** that the file is ready, `category = 'audio'`, ≤ `SOUND_MAX_BYTES` (250 MB; ≤ `SOUND_INSTANT_MAX_BYTES` = 10 MB when the reported duration is up to 30 s, because the browser reports the duration and an effect is decoded whole on every device; `soundFileProblem` says `instantSize` first), in the
  current Soundboard folder, uploaded by the caller, not already a sound, and that the team has < `SOUND_MAX_COUNT` (300) visible sounds; nothing
  written → one count tells **409 `soundboard_full`** from **409 `sound_invalid`**. The category reuses the stored spelling of one with the same
  `categoryKey` (case and accents ignored; `shared/validation/soundboard.ts`). `SoundUploadDialog` (lazy) takes a **batch** of up to
  `SOUND_UPLOAD_BATCH_MAX` (20) audios, one `SoundUploadRow` each (own name, category, checks, progress, result). The batch state and the upload
  live in `useSoundBatchUpload`; a row only renders its item, and its Regle form edits `item.fields` in place. It checks type, 250 MB and 2 h in the
  browser (`measureAudioDuration`, `app/utils/audio-duration.ts`, at most `SOUND_MEASURE_CONCURRENCY` reads at a time) and uploads up to
  `SOUND_UPLOAD_CONCURRENCY` (3) rows at a time, with one `carpeta` request per send, but **registers them one at a time** (`registerSound` reads the
  count and the existing categories before inserting: two at once could pass 300 or store «juegos» next to «Juegos»); a slot frees after its row
  registers, so a full board is known before another upload starts. The cards sit in a grid (1 / `sm:2` / `lg:3` columns, dialog up to `max-w-5xl`, category
  help shown once above it); each card's header has a fixed height (file name on one line with `truncate` + `title`, the size line always present,
  the remove button's slot kept with `invisible` once saved) so the fields line up across a row, and a saved card gets `border-primary`. Cards whose
  category the person has not typed (`categoryEdited`) copy the first card's category, also when added later; never while sending or once saved.
  A failed row never stops the others, except `soundboard_full`, which stops the batch so the remaining audios are not uploaded only to be
  trashed. A row retries a failed registration **without re-uploading**, and its uploaded audio is discarded when the row is removed, the dialog is
  closed, the page is left or the server answers one of those 409s. **A lost registration response is not a failed registration** (the server may have
  saved it), so the browser never deletes that file itself: `registerSound` is idempotent for the caller (registering again a file that is already their
  sound answers with that sound, before the 300 count) and every cleanup goes through `POST /api/soundboard/sonidos/descartar { fileId }`
  (`discardSoundUpload`: one statement that trashes the file only if the caller uploaded it and no sound uses it, and answers `{ discarded, registered }`);
  on `registered` the dialog toasts «… sí se había guardado» and refetches the list (`refreshNuxtData(SOUNDS_KEY)`). Never call `DELETE /api/files/:id` from the
  upload flow. **Registering and discarding the same file take turns**: both run `soundFileTurn` (`SELECT 1 FROM files WHERE id = … FOR NO KEY UPDATE`) as the
  **first statement of the same `db.batch`** as the statement that decides. An `EXISTS` in each statement is not mutual exclusion (both passed at once and left a
  registered sound with its audio in the trash), and the lock must not move into the deciding statement: a statement that waits for a lock keeps the snapshot it
  took before waiting; the next statement of a `READ COMMITTED` transaction takes a new one. The lock is the file's row, so other files never wait.
  `test/db/soundboard-upload-race.spec.ts` (`bun run test:db`) runs both orderings on two real sessions behind a barrier transaction; it needs
  `CLOUDY_DB_TEST_URL` (a disposable migrated database; it refuses the app's three env files' databases and the process's own `NUXT_DATABASE_URL`, pooled or direct, checked in `test/db/target.ts` before any connection and covered offline by `test/unit/db-test-target.spec.ts`; a missing env file is skipped, but one that exists and cannot be read stops the run (`readEnvFileIfPresent` in `scripts/env.ts`), because an unknown protected database cannot be ruled out; it deletes nothing and leaves rows tagged `race-<run>`). Stopping a send (cancel, leaving, or a full board) also releases rows still waiting for their audio to be read, the folder or the ticket
  (`SubmitControl`: `halted()` is rechecked after every wait, so no PUT starts on a stopped send; the folder and ticket requests are awaited through
  `unlessStopped`, so the row is released **while the request is still pending**: a late folder asks for no ticket, a late ticket releases its reservation once,
  also when it arrives during the next send); a full board does not abort PUTs already running. A row
  removed while its duration read is queued never opens an `<audio>`; an unreadable file found during a send focuses its file error (`file-error`), not a field. Each success toasts; the page gets a send's new sounds **together** when the send ends
  (`uploaded: Sound[]` → `useSounds().added(sounds)`, one list update and one refetch), and the dialog closes once every row is saved (a failed or
  unsendable row keeps it open). While a send runs the dialog cannot be closed, but its «Cerrar» button becomes **«Cancelar subida»** (`cancel()`): no further row starts, PUTs in
  progress are aborted (reservation released, row back to ready) and an audio that already arrived finishes being saved; leaving the page aborts the PUTs too. A row shows a circular indicator at its bottom right while it is read or saved (spinner) or uploaded (`radial-progress` with the %). **Deleting = trashing the drive file**: `POST /api/soundboard/sonidos/papelera`
  (≤ 100 ids, author or `sounds.moderate` = admin, `trashFileOps` in one `db.batch`, `{ trashed, skipped }`); every read joins `files` visible, so a
  trashed sound disappears from the grid, favorites, packs and the calendar and comes back when the file is restored from Papelera; the purge removes
  the rows by cascade (no cron step, no code that hard-deletes sounds). The board holds 300 sounds and both id lists cap at 100: `useSounds().trash` sends
  batches of `SOUND_TRASH_MAX` after one confirmation and sums the result, and `SoundPackDialog` explains the limit instead of sending more than
  `SOUND_PACK_MAX_SOUNDS`. Favorites: `PUT`/`DELETE …/sonidos/:id/favorito`, idempotent, `isFavorite` by
  `EXISTS` for the caller only; the browser writes them one at a time per sound (`favoriteWrites`), so quick taps cannot be stored out of order. Writes and the overlay belong to the **session** that tapped (`favoriteWrites` is keyed by `useMe().sessionEpoch` + sound, the overlay state is `{ owner: <epoch>, shown }`; never compare user ids, the same person signing back in is another session): a write that returns after its session ended (sign-out, another account, or the same account signing back in on the same tab) sends nothing more, toasts nothing and never touches the new session's list or overlay; if its request had been saved and there is a session, it refetches the list once (`refreshNuxtData(SOUNDS_KEY)`), because that list may have been loaded before the save. The star on screen while a write is pending is an overlay (`useState(FAVORITE_OVERRIDES_KEY)`, applied in `useSounds().sounds`), not a patch of the `useFetch` data: a list refresh replaces that data and may carry the value from before the write. When the write ends, the stored value is written into the list and the overlay dropped; if a list request is in flight then (it started before the write ended), that waits for it first. No extra refresh within a session. Packs mirror song collections (`server/utils/sound-collections.ts`): any member creates and adds/removes sounds, author
  or admin renames/deletes (403 otherwise; the UI hides the actions), `GET /api/soundboard/packs` returns each pack's visible `soundIds` (JSON, ≤ 100,
  `SOUND_PACK_MAX_SOUNDS` → 409 `pack_full`) so `?pack=<id>` filters in the browser. The list (`GET /api/soundboard/sonidos`) is **one unpaginated
  query** (≤ 300 rows) fetched with the SSR (`useFetch` key `soundboard-sounds`); chips («Todos», «Favoritos», categories), `?buscar=` and `?pack=` filter
  it in the browser with `soundMatches` (accent-insensitive, unlike `matchesText`); optimistic star/delete write the `useFetch` data. All SQL of
  `sounds`/`sound_favorites` lives in `server/utils/sounds.ts`, of packs in `sound-collections.ts` (plus the calendar read in `work-day-materials.ts`);
  endpoints under `server/api/soundboard/` never touch drizzle (`architecture.spec.ts`). **Playback**: `app/utils/sound-engine.ts` is the **only** importer of
  `howler` (dynamic `import()`, `architecture.spec.ts`); one `Howl` per sound (`html5: false`, Web Audio, `src` = `/api/files/<fileId>/content`, the 302
  that the XHR follows to the bucket, `format` from the extension) and one instance per sound (the card toggles play / pause; sounds overlap).
  `useSoundPlayer` keeps UI state and the handles in the module (browser-only writes); it belongs to the app, not the page: leaving the board keeps
  what plays or is paused (the tray shows it) and only unloads idle preloads (`releaseIdle`); `stopSoundEffects()` ends everything on sign-out. Preload after `onNuxtReady`: favorites, then the open pack, then what is visible, up to `SOUND_PRELOAD_BUDGET_MS`
  (180 s of audio, about 10 MB decoded per 30 s); the rest loads on the first tap (card shows «Cargando», a second tap cancels). **howler does not start a download on `play()`** when `preload` is false
  (it only queues it), so the engine keeps the pending play itself: `play()` on an unloaded `Howl` calls `load()` once (howler's `load()` would repeat a
  download in progress) and plays on `onload`; a `stop()` before that just drops the pending play (howler's queue would play for an instant first). The
  howler fake of `useSoundPlayer.spec.ts` mirrors this: `play()` alone never loads. Progress is read with
  `useRafFn` only while something plays, and **only the active card reads it**: `SoundGrid` passes `positionOf` (the function) to each `SoundCard`, never
  `positionOf(id)`, or one effect re-renders the 300-card grid on every frame; the card's `<progress>` drops daisyUI's `inline-size` transition for the same
  reason (it animated layout on every frame). Measured in a production build with 300 cards and one effect playing: main thread busy 2009 → 228 ms per 4 s (91 idle); with the CPU throttled 4×, 55 → 192 frames in 4 s. `SoundGlobalBar` is a compact bar in the header's top-right corner from `lg` (pinned `fixed` at the top centre of the content column once its header anchor scrolls under the top bar; `useIntersectionObserver`) and docked at the bottom above the floating bar below `lg` (publishes `--mobile-dock-h`, see Mobile navigation), with no visible title (region «Reproducción global»): Pause / Resume, Stop, volume, separator and «Subir sonido» (emits `upload`). Global Pause / Resume is **one** button: Pause while anything plays (remembers what it froze in
  `pausedByGlobal`), Resume otherwise (only that; disabled when there is nothing, with the reason «No hay sonidos sonando ni en pausa» as `sr-only`);
  Stop resets everything; the slider has no visible label (`aria-label` «Volumen global») and its percentage is an `aria-hidden` bubble over
  the thumb, shown only while dragging or with keyboard focus; the volume is `Howler.volume` stored in `useLocalStorage('soundboard-volume', 0.7,
  { initOnMounted: true })`. A load error marks the card (retry unloads and loads again) and refreshes the list at most once per 5 s, never after the page is left (the file may be
  in the trash). Cards are text only (no images); the icon tile tone comes from `categoryTone` (never `warning`/`error`), the waveform is decorative
  (`waveformBars(id)`), and the playing state is text + icon + colour. Selection uses `ui/SelectionBar` («Agregar a pack», «Quitar del pack» inside a
  pack, «Eliminar») and is pruned to what is visible. **Calendar link**: `work_day_materials.sound_collection_id` (cascade, per-day partial unique
  index) and the one-reference CHECK over four columns; `soundCollectionIds` in `workDayInput` defaults to `[]`; the detail batch has 10 reads (packs with
  a count of visible sounds and their sound names); the form's «Sonidos» tab loads `/api/soundboard/packs`; the detail lists the sounds (no per-sound
  link) and «Abrir en el soundboard» goes to `/soundboard?pack=<id>`. Search: area `soundboard` (`sound`, `pack`), and «Global» also lists sounds
  (with the «Audio» tag) and packs (only with no tag) from the same full lists. Component tests mock `howler` with `vi.mock('howler', …)`; e2e
  (`test/e2e/soundboard.spec.ts`) upload `test/fixtures/files/audio.wav` and play it for real.
  **Limits**: audio in the **whole drive** may weigh up to `MAX_AUDIO_FILE_SIZE` (250 MB) through `maxFileSizeFor(ext)` in `checkUploadFile` /
  `uploadInput` (the 413 names the right cap); every other type keeps `MAX_FILE_SIZE` (100 MB), which YouTube and prayer imports keep using.
  **Long sounds** (`isLongSound`: over `SOUND_INSTANT_MAX_MS` = 30 s) never go through howler (`preload` skips them, `toggle` ignores them): their card
  shows «Largo» and its main button is the «Abrir reproductor de <name>» link; short cards get the same link (`lucide:headphones`) before the checkbox.
  **Sound page** `/soundboard/<id>` (the sound's UUID; `app/pages/soundboard/[id].vue`, the board moved to `soundboard/index.vue`): `useSoundDetail`
  → `GET /api/soundboard/sonidos/:id` (`getSound`, `SoundDetail` = `Sound` + `sizeBytes`, `mimeType`, `fileName`; 404 when gone; a non-UUID id is
  never requested and shows the same «ya no está» state), `SoundLongPlayer` (play / pause, ±15 s, position `range` with `aria-valuetext` «m:ss de
  h:mm:ss», own volume `useLocalStorage('soundboard-player-volume', 1)`), details and «Acciones» (Volver, Descargar = `content?download=1`, Agregar a
  un pack = `LazySoundPackDialog`; there is no «Reproducir en segundo plano»: the tray appears by itself when the page is left). `formatSoundTime` reads `h:mm:ss` from one hour, and `formatSoundProgress` puts the elapsed time in the same format as the total («0:30:18 de 1:00:00»).
  **Long-player engine** (`useLongPlayer`): a module singleton created in the browser on first play: one detached `new Audio()` plus a **detached
  `effectScope(true)`** running `useMediaControls`, so playback survives page and layout changes (`AppShell` remounts between dashboard and calendar).
  The track lives there too (never written on the server); Media Session (name, «Cloudy», play / pause / ±15 s / seek) and `stopAllMedia()` on
  sign-out (`useAuthClient().signOut`) and on a lost session (`plugins/api-errors.ts`: 401, or 403 by account status; login and `/pendiente` have no tray) need no Nuxt context. That 401/403 handling only runs for the session that sent the request: `useMe()` keeps a session counter (`sessionEpoch`, `useState('me-epoch')`; it goes up on `clearMe()` and when `refreshMe()` returns another user id or none, never for the same user) and `$api` compares it with the value read before sending, so a late answer from a previous session still rejects for its caller but closes no player, clears no profile and redirects nobody (`test/nuxt/api-errors.spec.ts`). Actions call the element directly (`play()` inside the click, for iOS). Source =
  `/api/files/<fileId>/content?stream=1`: presigned for 3 h and `Cache-Control: no-store` (the browser keeps the URL for `Range` requests; a reload
  must get a new one). One automatic recovery per opening (reload, same position, resume), then the error with «Reintentar»; the position to resume is the engine's `pendingSeek`, applied by one `loadedmetadata` listener (never a `once` listener per load: a failed load would leave it for the next track). `pendingSeek` **survives a failed load**: recovery and «Reintentar» resume from it (`resumePoint`), not from the element's clock, which the new load already reset to 0. Until `loadedmetadata` of the current source the duration is the sound's stored one and a seek only moves `pendingSeek` (the previous track must not cap the new one). Every `load()` / `start()` takes a new `attempt` and a `play()` rejection of an older attempt is ignored. `playing` is the engine's own flag (the element's `playing` event), not `useMediaControls`' one, which is already true on `play`, so nothing says «Sonando» before audio is heard. Effects' global pause /
  stop / volume never touch it. **Tray row** in `MediaTray` (`LazyMediaTray v-if` in `AppShell`: a track is loaded and its full player is not on screen; `SoundLongPlayer` registers its id in
  `useLongPlayer().fullPlayerId` while mounted, because a detail page that answers 404 or 500 shows no controls and the tray must stay; after the retries ran
  out it shows the whole message on its own line and a visible «Reintentar»): the **top** tray of the bottom stack (above the YouTube and Canciones trays; `lg:bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+1rem)]`),
  publishes `--audio-tray-h`, which the four selection bars and `<main>`'s padding add. Component tests stub `Audio` with `vi.stubGlobal` and call
  `stopAllMedia()` in `afterEach`; e2e (`test/e2e/soundboard-player.spec.ts`, fixture `audio-largo.mp3`, 40 s) navigate client-side (a `goto`
  reloads and cuts the audio).
- Continuous playback (change `reproduccion-continua-bandejas`): media keeps playing across client-side navigation in the dashboard and
  calendar layouts, and `MediaTray` (`app/components/media/`, rows from `useMediaTray`) shows controls for whatever plays or is paused
  **outside its full controls**: the YouTube video (not on its page), the long track (not while its `SoundLongPlayer` / `DriveVideoPlayer`
  is mounted) and each active short effect (not while the board is mounted: `useSoundPlayer().boardShown`). Presentation follows what is
  **mounted**, never route events, so a cancelled navigation, a query-only change or a focus change switches nothing; there is no
  action to "send" media to the tray. **Visible players never move in the DOM** (moving an `<iframe>` reloads it, removing a `<video>`
  pauses it): `createMediaOverlay` (`app/utils/media-overlay.ts`) appends one fixed container to `<body>` (`z-10`, under the top bar,
  trays, selection bars and dialogs), positions it over the page's placeholder every frame while anchored, and parks it offscreen at
  480 × 270, `inert` and `aria-hidden`, otherwise. The anchored player's own controls are therefore last in the tab order (accepted).
  **YouTube** (`useYoutubePlayback`): one iframe created by Play on `/youtube/<id>` (`enablejsapi=1&origin=`), controlled with the
  embed's `postMessage` protocol in `app/utils/youtube-embed.ts` (no external script; only messages from that iframe's window and the
  `youtube-nocookie.com` origin count). Status stays `loading` until the embed reports one; no answer in `YOUTUBE_READY_TIMEOUT_MS`
  (15 s), or no state within `YOUTUBE_COMMAND_TIMEOUT_MS` (10 s) of a Play command or of the embed saying it is ready, → `unresponsive`
  (tray says so, offers «Abrir» and close, no fake play/pause; a later state recovers it); `onError` → `error`. Starting another video
  replaces it. The external window (`/youtube/<id>/ventana`, `autoplay`) keeps its own inline iframe. **Policy**: YouTube's developer
  policies forbid background players (not displayed) and players under 200 × 200; the team chose the controls-only tray anyway
  (recorded in the change's design). **Drive media**: `FilePreview` audio uses `SoundLongPlayer` and video uses `DriveVideoPlayer`, both
  on `useLongPlayer` with `fileTrack(file)` (`kind`, `href` back to `/archivos/ver/<id>`); a video track gets a `<video>` in the overlay
  (`attach(id, el)` anchors it and turns on native controls). `content?stream=1` now covers video too (3 h, `no-store`). Session end:
  `stopAllMedia()` (`app/utils/stop-all-media.ts`) from `signOut` and `plugins/api-errors.ts`; each player ignores late events of what it
  closed (`alive(entry)` in `useSoundPlayer`, the iframe identity in `useYoutubePlayback`). Tests: `test/nuxt/media-continuity.spec.ts`,
  `MediaTray.spec.ts`; happy-dom gives iframes no `contentWindow`, so define one to spy on commands. E2E: `test/e2e/media-continuity.spec.ts`
  (the stub embed page from `routeYoutubeEmbed` speaks the protocol).
- `/pendiente` watches the account (change `cuenta-aprobada-en-vivo`): `useAccountWatch` (used only by that page) polls `GET /api/me`
  through `useApi()` every `POLL_INTERVAL_MS` (5 s) with the tab visible and every `ACCOUNT_WATCH_HIDDEN_MS` (30 s) hidden (the tab title is
  the signal for someone in another app), never offline, at once when the tab or the network returns, and not on mount. It polls only
  while the profile is `pending` or `disabled` (**`removed` is final and never polls**) and stops for good once the account is active.
  It writes `useMe().me` itself, only on success (`refreshMe()` nulls `me` on any failure and would blank the e-mail), with `retry: 0`,
  and drops a response that arrives after sign-out or unmount. The page **never redirects by itself**: it swaps to «¡Tu cuenta fue
  aprobada!» / «Tu cuenta vuelve a estar activa» inside an `aria-live` container present from the SSR, focuses «Entrar a Cloudy»
  (`navigateTo('/')`, no second sign-in: the session is still valid), shows a toast (`messages.account`) and changes the tab title.
  No e-mail or other notification, no server change. Component tests fake only `setInterval`/`clearInterval` and must `unmount()`.
- Mobile navigation (change `mobile-bottom-navigation`): below `lg` there is no top header and no side menu. `AppTopbar` is **one** `<header>` (one «Abrir menú»,
  one search; never render a second copy): `fixed inset-x-3`, rounded, above the bottom safe area below `lg`, and the usual `lg:sticky lg:top-0 lg:h-16` from `lg`.
  It publishes `--mobile-bar-h` (its `offsetHeight` + resting bottom offset, in px) and `--mobile-nav-h` = `calc(<that> + var(--mobile-dock-h, 0px))` on `<html>` **only below `lg`** (`--mobile-dock-h` is a page bar docked right above it, today only the Soundboard's `SoundGlobalBar`, which sets and removes it itself; so every consumer of `--mobile-nav-h` stacks above both, and anything that needs the bar alone reads `--mobile-bar-h`); `globals.css` holds the SSR fallback
  (`calc(4rem + max(0.75rem, env(safe-area-inset-bottom)))`) and the `0px` that wins from `lg`, plus `--app-header-h` (`0px` / `4rem`). While the search is focused it
  also sets `--keyboard-inset` on itself from `window.visualViewport`, so the bar rises above a virtual keyboard (not while unfocused: pinch-zoom shrinks the visual
  viewport too); that inset is **not** part of `--mobile-nav-h`. **Bottom stack below `lg`** (gap `0.5rem`; from `lg` nothing changed: trays `bottom-4 right-4 w-96`,
  selection bars a card beside them): bar `bottom: max(0.75rem, safe-area)` → YouTube tray `bottom-[calc(var(--mobile-nav-h,0px)+0.5rem)]` → Canciones tray
  `+var(--youtube-tray-h,0px)` → playback tray `MediaTray` `+var(--song-tray-h,0px)` → selection bars `+var(--audio-tray-h,0px)`. The tray variables hold **only their own height plus their gap** (8 px below `lg`, 16 px
  from `lg`; the breakpoint inside both trays is `lg`, not `sm`), so every consumer adds `--mobile-nav-h` exactly once; `AppShell` pads `<main>` with
  `pb-[calc(var(--mobile-nav-h,0px)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1rem)]` and adds the tray heights when they are open
  (`--selection-bar-h` is the selection bar's own height, see "Multi-select"; from `lg` the padding is the `max()` of trays and bar). Tray lists cap at `max-h-[20dvh]` below `lg` (`MediaTray`: `max-h-[30dvh]`, and only with more than one row); selection bars have no
  `max-h`/`overflow` (their pickers open upward, outside the bar, and would be clipped): on a short screen the trays collapse. Toasts are `sticky top-4 lg:top-20`.
  **Menu**: `AppShell` keeps only `mobileOpen`; «Abrir menú» (`aria-expanded`, `aria-controls="app-mobile-menu"`) opens `ui/BottomDrawer.vue`, a native `<dialog>`
  (`modal modal-bottom`) that owns the focus trap, Escape, scroll lock (daisyUI `:root:has(.modal[open])`) and top layer: no `inert`, `useScrollLock` or key handler in the
  shell. `BottomDrawer` is controlled (`open`, emits `close`; its button, backdrop and Escape only emit) and has a `data-phase` (`closed` | `open` | `closing`): on close the
  dialog **stays `open`** while the box slides down and is closed on the box's `transitionend` (`translate`), a 350 ms fallback, or at once under reduced motion; reopening
  while closing never calls `showModal()` twice. So `useOpenModal`/`AppToast` keep toasts inside it until it is really closed. Initial focus goes to `[data-autofocus]`
  in the slot (retried per frame for up to 600 ms: daisyUI transitions `visibility` and a hidden link refuses focus); on close focus returns to the opener, or to
  `fallbackFocus` (`#contenido`) when the opener is no longer rendered (the `lg:hidden` trigger after a resize). The content is `LazyAppMobileMenu` behind `menuOpened`
  (set on the first open, never unset, so it survives the closing animation); its module is imported from `onNuxtReady` below `lg` and it emits `ready` so the sheet can
  focus its first link. `AppMobileMenu` and `AppSidebar` share `useNavItems()` (role + resolvable route); counts are announced through the link's `aria-label`
  («Solicitudes, 3 pendientes»). `AppSidebar` is only shown from `lg` (`hidden lg:block`), after the content in the DOM. Component tests: happy-dom applies no CSS, so
  scope menu selectors to `dialog#app-mobile-menu`, mock `usePreferredReducedMotion` (`'reduce'` closes synchronously) and dispatch `transitionend` by hand; in e2e a
  collapsed tray hides its list, so locate trays with `section:has(ul[aria-label=…])`, not `getByRole('list')`.
- Search panel (change `search-redesign`): the top-bar field (`AppTopbar`, still the one search of the mobile bar) is an APG
  combobox (`role="combobox"`, label «Buscar», `aria-controls="search-panel-results"`, `aria-activedescendant`) that opens a
  non-modal panel on focus, `/` or typing: above the bar below `lg` (max height from `visualViewport`, so the keyboard never covers
  it; the header goes `z-50` while open), below the header from `lg`. Its body `components/search/SearchPanel.vue` is lazy
  (`LazySearchPanel` behind `opened`, prefetched in `onNuxtReady`) and stays mounted after the first open; the live region lives in
  the bar. It closes on Escape (focus back to the field), outside click, focus leaving the form and a **path** change (`afterEach`
  ignores query-only changes: the panel itself writes `?buscar=`/`?type=`). Two modes: «Global» = drive files and folders
  (`/api/files/search`; Enter with no active option → `/archivos?q=`) and «Esta página» (default where the route has a collection,
  `searchAreaFor` in `app/utils/search-areas.ts`). Areas, categories (label, lucide icon, daisyUI tone for a decorative dot; tags
  show a check when pressed) and data sources live in `app/utils/search-areas.ts` and `search-sources.ts`: paginated lists use the
  list's own endpoint with `q` (folder children = direct children only, `songs/history`, `youtube/history`, `users`, `activity`,
  `peticiones`, new `GET /api/calendario/buscar`), full lists (trash, submissions, song/prayer collections, playlists) are fetched once
  per opening with `useApi()` (never the pages' `useFetch` keys: pickers read them) and filtered with `matchesText` (same rule as
  `ILIKE '%q%'`, `textMatch`/`likePattern` in `server/utils/search.ts`). Drive `type` is now a comma list of kinds (`folder` + file
  categories; `fileKindList`, `kindFilters`): empty = all, folders only if listed, files `category IN (…)`. **Page sync**: in «Esta
  página» the text is the page's filter `?buscar=` (`usePageSearch`, written after the same 300 ms pause; `useQueryReplace` merges
  pending writes and `set` compares with the pending query, or clearing during a write is lost). Pages filter with it (Peticiones'
  toolbar box mirrors it in `usePrayerFilters`; Archivos uses it as a folder-scoped name filter, `?q=` wins); on folder pages the
  tags *are* `?type=` (the filter row gained «Carpetas»). Extra page filters reach the panel through `usePageSearchContext` (client-
  only module ref: Peticiones dates/order, Solicitudes tab, Actividad action/actor; Archivos folder/sort come from the route).
  `PageSearchNotice` (in `AppShell`) shows «Filtrando por «…»» + «Quitar filtro» except where the page has its own box; filtered
  empty lists use `SearchEmptyState`. Records without a page are revealed: list items carry `data-search-hit="<category>:<id>"`
  and `useSearchReveal` waits ≤ 5 s for the first **visible** one (Usuarios has card + row), scrolls, focuses its first control and
  sets `data-search-revealed` for 2 s; not found → focus `#contenido` + toast. Calendar days navigate to `?fecha=` and reveal the
  event button. **Find in page** (pages without a collection) walks visible text of `#contenido` and paints with the CSS Custom
  Highlight API (`::highlight(cloudy-find|cloudy-find-current)` in `globals.css`), no DOM rewriting; highlights go on close. In
  component tests happy-dom returns a new `CSS` per read: stub it whole with `vi.stubGlobal('CSS', …)`. Migration `0018` adds
  trigram indexes for the newly searched columns (indexes only). E2E: `test/e2e/search.spec.ts` (`SEARCH_SHOTS=1` saves screenshots).
- Toasts and modals: every dialog is a `<dialog>` opened with `showModal()` (top layer), so nothing outside it is painted above it, clickable or announced.
  `AppToast` (one per layout) therefore mounts the stack (`AppToastStack`, the markup and the live region) **inside the topmost open dialog** while one is open:
  `useOpenModal()` keeps the opening order with a single `MutationObserver` on `document.body` (the `open` attribute, plus dialogs removed while open), so stacked
  dialogs work (a `ConfirmDialog` over the Peticiones review) and no dialog component needs to know about toasts. Inside a dialog the zero-height wrapper is
  `fixed inset-x-0 top-4`. Keep the `<Teleport v-if="modal">` + `<AppToastStack v-else>` shape: a `<Teleport :disabled>` with no target that goes through SSR
  hydration records its own placeholder as the target anchor (Vue 3.5 `hydrateTeleport`), moves it into the dialog on the first target change and then breaks the
  component when it has to come back; component tests (no hydration) do not catch it, the e2e does. E2E assert with `elementFromPoint` on the toast's centre
  (`toastState` in `peticiones.spec.ts`), not with visibility: a covered toast is still "visible" to Playwright. Select toasts with `[data-toast-region] .alert`.
- Access frame (change `rediseno-pantallas-acceso`): `layouts/auth.vue` (login, registro, recuperar, restablecer, pendiente) is a grid
  `lg:grid-cols-[minmax(0,7fr)_minmax(24rem,3fr)]`: the decorative landscape (`AuthHero`) on 70 % and the form column on 30 % from 1280 px;
  between 1024 and 1279 px the form keeps 24 rem. Below `lg` the page is form-only. The form column is the page's only `<main id="contenido">`
  and comes **first in the DOM** (the hero is placed before it with `lg:order-first`, `aria-hidden`, nothing focusable); `AppToast` lives inside
  it (a grid item would steal a column). **Phones never download the hero**: `<picture>` sources carry `media="(min-width: 64rem)"` and the
  `<img>` `src` is a 1×1 data URI, and because Nuxt lists imported files as `assets` of the importing chunk (which become resource hints
  for every viewport) a `build:manifest` hook in `nuxt.config.ts` drops the `sunset-*` files from the manifest; the only hint left is
  `AuthHero`'s own media-gated AVIF preload (the desktop LCP). Files: `app/assets/img/auth/sunset-{960,1440}.{avif,webp}` (master
  1452 × 1083, not in the repo), budgets AVIF ≤ 90 / 180 KB, WebP ≤ 150 / 300 KB; regenerate with a one-off script using the `sharp` already
  in `node_modules` (`resize({ width })`, AVIF `quality: 50, effort: 6`, WebP `quality: 72, effort: 6`; not a `package.json` script).
  `sizes="max(70vw, 134vh)"` because with `object-cover` at full height the height usually decides the painted width.
  `AuthForm` fields take an optional decorative `icon` and every password field gets a show/hide button named «Mostrar|Ocultar <label in lower
  case>» (`aria-pressed`, `aria-controls`, 45 px, `mousedown.prevent` so it never blurs the input, state resets on unmount; Mi perfil gets it
  too); a per-field slot `after-<name>` holds the login's «¿Olvidaste tu contraseña?». Icons inside the form use `size-5!` (the per-icon rule
  of `@nuxt/icon` is unlayered and the fieldset is `text-xs`). The icon and button are positioned over a normal `input.input`, not a
  daisyUI `label.input` wrapper: the extra label would pollute the input's accessible name. Because the button's name contains
  «contraseña», e2e must use `getByLabel('Contraseña', { exact: true })` (also for «Confirmar contraseña»): Playwright's `getByLabel` is a
  substring match that includes `aria-label`. E2E: `test/e2e/auth-pages.spec.ts` (ratios, no hero request below `lg`, one AVIF ≤ 180 KB,
  keyboard order, toggle).
- `guest_submissions.completed_at` is stamped with the server clock, like the pulse cursor: with Postgres' `now()` a
  skew of seconds would drop the live toast.
- The guest access-request layer was removed (migration `drizzle/0008_*`: drops `guest_access_requests`,
  `guest_submissions.origin` / `access_granted_by` and their enums). The `access.approve` / `access.reject` values stay
  in the `activity_action` enum (Postgres cannot drop enum values and old `activity_log` rows use them), and their labels
  stay in `app/utils/activity-labels.ts`. Same for `file.text_edit` after migration `0011` retired the image-text reads:
  nothing writes it any more, but the value and its label stay for old rows.

## Workflow

- Spec-driven: every piece of work is specified as a change before it is implemented, with whatever spec framework the repo
  has installed (its folder, CLI and skills give the exact commands; do not hard-code one framework in this file). Flow:
  explore (thinking only) → propose (proposal, design, tasks) → apply → archive. Proposals and designs must respect the
  principles in this file. A change that alters product behavior carries delta specs; a tooling or docs change states that it
  has none.
- **Definition of done for every task and every group** (groups are the numbered sections of the change's task list).
  When a task or group is implemented, run these in order and do not mark it complete or start the next one until all pass:
  1. `bun run typecheck`, then the tests that cover the change: `bun run test:unit`, `bun run test:nuxt`
     and, when the change touches a user story or protected route, `bun run test:e2e`. At the end of a
     group run the full set plus `bun run test:coverage`. Fix failures; never skip or weaken a test.
  2. **Browser verification, always last**, after tests are green: start `bun run dev` and exercise the
     scenarios of the change (its specs or its tasks) in a real browser (use the `agent-browser` skill) at 360 px
     and ≥ 1280 px, in dark and light themes, checking loading/empty/error/content states, keyboard
     focus and console errors. Use `.env.development` data only; never run destructive steps.
  3. Report what ran and the outcome (tests and browser findings) before ticking the task in the change's task list.
  Skipped steps must be stated explicitly, with the reason.
- One branch per change, named after it (e.g. `fresh-start`), merged into `main` via PR.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
- Merge gates: typecheck + build, `test:unit`/`test:nuxt`/`test:e2e` green with coverage, manual check
  at 360 px and ≥ 1280 px in dark and light themes, no performance budget regressions, code review.

## Notes

Based in your knowledge, every time you will decide to run a peligrous command like dropping a table or running an mcp database command, ask me and you can't run without my permission.
