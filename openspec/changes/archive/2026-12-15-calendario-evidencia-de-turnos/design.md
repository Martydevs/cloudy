# Design

## Context

- Status lived only on the day (`work_days.status`), changed by `setWorkDayStatus` (admins any day, editors their own).
- `PATCH /api/calendario/:id` deleted and re-inserted every range, so range ids changed on each edit.
- "Realtime" is the 5 s pulse (`usePulsePolling` → `GET /api/realtime/pulse`), one `db.batch`.
- Drive uploads are ticket → direct PUT → `complete` (size, signature, thumbnail, activity). Folders are rows of
  `folders`; duplicate names get a ` (2)` suffix (`takenNames`, `withSuffix`, `retryOnUniqueViolation`).

## Goals / Non-Goals

- **Goals**: a live notice of the active day everywhere; a status and a photo per shift; the photo in the drive; status
  only for assigned people; no new dependency.
- **Non-goals**: notifications, status history, server-side image work, a new storage prefix or table.

## Decisions

### D1. The notice rides on the pulse

`activeWorkDaysQuery(today)` (in `work-days.ts`) is added to the pulse's existing batch: today's days with
`status = 'in_progress'` and two correlated counts. «Today» is `todayInCalendarZone(now)`. Every editor and admin gets
it; it carries no names or photos. The client keeps it in `useState('pulse-active-days')` and `ActiveWorkDayBanner`
(mounted in `AppShell`) renders it; `useWorkCalendar().refresh()` asks for an extra pulse after each change.

*Alternative considered*: an SSR fetch in the layout so the notice is in the first paint. Rejected: one more query on
every page load for something that is usually empty. Accepted cost: when a day is active, the notice appears after the
first pulse and pushes the content down once (about 56 px).

### D2. Status per shift, day status derived and stored

`work_day_slots` gains `status`, `ended_at`, `ended_by`, `evidence_file_id`. `work_days.status` stays a stored column
(the calendar, the list and the pulse filter by it) and `dayStatusQuery` recomputes it as the last statement of every
batch that changes shifts, so it can never disagree with them. The same rule exists as the pure
`deriveWorkDayStatus` for tests and docs.

*Alternative considered*: compute the day status on read. Rejected: every read and the pulse filter would need the
aggregate.

### D3. Assigned only, checked inside the write

`setWorkSlotStatus` and `startWorkDay` put `EXISTS (member row)` in the `UPDATE` itself. If nothing was written, one
read batch tells 404 (day or shift gone) from 403 `not_assigned`. There is no admin shortcut:
`canSetWorkDayStatus` returns true only for a member, and the UI uses it to draw or hide the buttons.

### D4. Evidence is a drive file in the day's folder

`POST …/rangos/:slotId/evidencia` (assigned only) ensures the folder: one per day, in the drive root, created lazily
and stored in `work_days.evidence_folder_id` (`ON DELETE SET NULL`); if it was trashed or purged, a new one is created.
It answers `{ folderId, fileName }` and no binary passes through it. The browser then uses the existing upload flow.
Finishing (`PATCH …/rangos/:slotId/estado` with `fileId`) checks, in the same `UPDATE`, that the file is a ready,
visible image, is in this day's evidence folder, was uploaded by the actor and is not the photo of another shift:
otherwise `409 evidence_invalid`; without `fileId`, `409 evidence_required`. `evidence_file_id` is `ON DELETE SET NULL`.
Reads join `files` only when the file is still visible, so a trashed photo shows «Evidencia no disponible»; a finished
shift with no `ended_at` is one from before the requirement («Sin evidencia (anterior al requisito)»).

*Alternative considered*: a `work_slot_evidence` table and a `evidencia/` bucket prefix. Rejected: it would duplicate
upload validation, thumbnails, cleanup of abandoned uploads and a place to browse the photos.

### D5. Editing keeps ranges by id

`workDayInput.slots[].id` is optional. `updateWorkDay` reads the day's current range ids with the other checks, updates
the hours of the ranges that are still there, inserts the rest as «Sin iniciar», deletes the missing ones and derives
the day status, all in one batch. No drive file is deleted by this endpoint.

### D6. UI and the JS budget

`WorkSlotEvidence` is lazy and behind `v-if` (it loads when «Finalizar turno» is pressed), and `heic-to` stays behind
its dynamic import, so no route's initial JS grows beyond the small banner in the shared shell. The panel keeps a
fixed-size preview box, labels both file inputs, shows progress in a live region and offers «Reintentar»; a photo that
was already uploaded is not uploaded again when only the status request failed.

## Risks / Trade-offs

- Admins lose the ability to change the status of days they are not assigned to (decided by the team).
- Two members preparing the folder of the same day at the same instant could create two folders; the last one stored
  wins and the other stays as an empty drive folder.
- Backfilled finished shifts have no photo, by design.

## Migration Plan

Migration `0016_work_slot_evidence` is additive. Apply per environment (`bun run db:migrate`, `db:migrate:test`,
`db:migrate:prod`): for a person. Rollback is deploying the previous code; the new columns are ignored by it.
