# Proposal

## Why

The team often finds the effect or song they need for an activity on YouTube, but getting it into the Soundboard
today takes four manual steps: download the MP3, find it on disk, open «Subir sonido» and retype a name and category.
A «Mover a soundboard» action on the video page turns that into one confirmation, reusing the MP3 conversion, the
browser transfer and the sound registration that already exist.

## What Changes

- New action «Mover a soundboard» in the metadata actions of `/youtube/<id>` (`YoutubeVideoMeta`), for the same
  editor/admin roles that can open the page. It is disabled, with the existing block reason, when the video cannot be
  downloaded.
- The action opens a dialog **before any work starts**: the sound name is prefilled with the video title (editable,
  1–60 characters, cut to 60), the category is required (1–40 characters) and suggests the categories already in the
  Soundboard with the existing convention (free text, matched without case or accents, the stored spelling wins).
  Fields validate with the existing sound schema.
- On confirmation the browser asks the existing YouTube service for an `mp3` job, downloads the signed file, measures
  its duration with the existing browser utility, uploads it with the normal presigned flow **into the system
  «Soundboard» folder** (not the drive root) and registers it as a sound. The video stays on YouTube; Cloudy keeps a
  catalog copy.
- Progress (preparing, downloading, uploading, saving), cancellation and actionable failures are shown in the dialog
  and on the video page; the import keeps running across in-app navigation and appears in the existing YouTube tray.
  Success shows a link to `/soundboard/<soundId>` and a toast with the same link; the page never navigates by itself.
  The new sound plays like any other: from its card if it lasts up to 30 s, through the streaming player otherwise.
- One active import per video: reopening the action while it runs shows its progress instead of starting another.
  Cancel releases the service job and any unfinished upload reservation. A failed registration is retried **without
  re-uploading**; abandoning an uploaded-but-unregistered audio goes through the existing discard endpoint, so a
  registration whose response was lost is never deleted.
- Limits stay exactly as they are: the 100 MB browser-transfer cap of YouTube imports, and the Soundboard's 2 h
  duration, 10 MB short-effect and 300-sound caps.

## Out of scope

- Importing several videos or a whole playlist to the Soundboard (history card menu, selection bar, playlist card).
- Choosing a fragment (start/end) of the video, or formats other than MP3.
- Raising the 100 MB transfer cap to the Soundboard's 250 MB, or relaxing any other limit.
- Adding the new sound to a pack from the dialog (it can be done afterwards from the sound's page).
- Any server, schema, migration, new endpoint, new dependency or new external service. No audio is proxied through a
  server function.
- Changes to «Guardar en el drive», which keeps saving to the drive root unchanged.

New dependencies or external services: **none**. The change reuses `cloudy-api` (already integrated through
`server/utils/cloudy-api.ts`), Neon Object Storage presigned uploads and the existing Soundboard endpoints.

## Capabilities

### New Capabilities
- `youtube-soundboard-import`: copying a YouTube video's audio into the Soundboard catalog from the video page —
  the confirmation dialog, the transfer and registration lifecycle, limits, cancellation, failure recovery and the
  link to the new sound.

### Modified Capabilities
<!-- None: `openspec/specs/` has no published capability yet (the Soundboard requirements live in the in-flight
     `soundboard` change). This change adds a new entry point but does not change any Soundboard or YouTube
     requirement; it relies on them as they are. -->

## Impact

- **UI**: `app/components/youtube/YoutubeVideoMeta.vue` (new action and status line), a new lazy dialog
  `app/components/youtube/YoutubeSoundboardDialog.vue`, a new section in `app/components/youtube/YoutubeDownloadTray.vue`,
  `app/components/app/AppShell.vue` (mount the tray while a soundboard import exists), copy in `app/utils/messages.ts`.
- **Logic**: a new composable `app/composables/useYoutubeSoundboardImport.ts`; the job/download/watchdog helpers of
  `useYoutubeDriveImport.ts` are shared rather than duplicated (behavior of the drive import unchanged).
- **APIs used, unchanged**: `POST/GET/DELETE /api/youtube/jobs…`, `POST /api/soundboard/carpeta`, `POST /api/uploads`,
  `POST /api/uploads/:id/complete`, `DELETE /api/uploads/:id`, `GET /api/soundboard/sonidos`,
  `POST /api/soundboard/sonidos`, `POST /api/soundboard/sonidos/descartar`.
- **Tests**: unit/component tests for the composable and dialog, e2e against the `cloudy-api` stub.
- **Budgets**: the dialog is lazy behind `v-if`, so the `/youtube/<id>` route's initial JS does not grow beyond the
  button and the composable.
