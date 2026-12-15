# Proposal

## Why

The team cannot see, from wherever they are in Cloudy, that a work day is happening right now. And a day is marked
«Finalizado» with one tap, with nothing that shows the work was done. The team wants a live notice of the active day and
a photo as evidence of each shift, kept where the rest of the material lives: the drive.

## What Changes

- **Live «Día activo» notice**: every dashboard page shows the work days of today (in `America/Monterrey`) that are
  «En proceso», with title, auditorium and «x de y turnos finalizados», linking to the calendar on that date. It comes
  from the existing 5 s pulse (`GET /api/realtime/pulse` gains `activeWorkDays`), with no names and no photos.
- **Status per shift**: each time range of a day (a shift) has its own status. The day's status is derived from its
  shifts (all finished → finished; some started → in progress; none → not started) in the same batch as every change.
- **Photo evidence**: finishing a shift requires a photo (phone camera or gallery; HEIC converted to JPEG in the
  browser). The photo is a normal drive file inside a folder created once per day in the drive root, named
  `<title> AAAA-MM-DD HHMM-HHMM`.
- **Only assigned members change status**, admins included: an admin who is not assigned to a day schedules and edits it
  but cannot start or finish its shifts (`403 not_assigned`). **BREAKING** for admins, who could change any day.
- **Editing keeps shifts**: `PATCH /api/calendario/:id` keeps the ranges that arrive with their `id` (status and photo
  included) instead of deleting and re-inserting them all.
- **Forms**: the create form no longer has a status field (a day is born «Sin iniciar»); the edit form shows it, enabled
  only for an assigned person, who can move the day to «En proceso» (starts every not-started shift).
- **List**: the quick «Iniciar» / «Finalizar» button of «Próximos días» is removed; the list shows the status and
  «x de y turnos finalizados».

### Out of scope

- A toast or push notification when a day starts; a notice for days that have not started.
- Renaming or moving the evidence folder when the event is edited; deleting photos from the calendar.
- A «reopen» button in the UI (the API allows a finished shift to go back to «En proceso»).
- A status history or activity-log entries for status changes (the folder creation and the upload are logged as usual).
- Server-side image processing.

### New dependency (AGENTS.md principle II)

None. No new package, external service, bucket prefix or table. The photo reuses the drive upload flow.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `work-calendar`: adds the live notice, per-shift status, photo evidence in a drive folder and shift-preserving edits;
  replaces «admins change the status of any day» with «only assigned members». The capability comes from the changes
  `calendario-dias-de-trabajo` and `calendario-estado-editores`, not archived yet, so the requirements are carried as
  `ADDED` and the older wording is reconciled in those specs.

## Impact

- **Database**: migration `0016_work_slot_evidence` (additive): `work_day_slots.status`, `ended_at`, `ended_by`,
  `evidence_file_id`; `work_days.evidence_folder_id`; a backfill copies each day's status to its shifts.
- **Shared**: `shared/validation/calendar.ts` (`workSlotStatusInput`, `deriveWorkDayStatus`, `evidenceFolderName`,
  `evidenceFileName`, slot `id`; `status` leaves `workDayInput`), `shared/permissions.ts`, `shared/types/api.ts`,
  `shared/constants/calendar.ts`.
- **Server**: `server/utils/work-days.ts`, `PATCH /api/calendario/:id/estado` (new meaning: start the day),
  new `PATCH /api/calendario/:id/rangos/:slotId/estado` and `POST /api/calendario/:id/rangos/:slotId/evidencia`,
  `GET /api/realtime/pulse`.
- **UI**: `ActiveWorkDayBanner.vue` (new, in `AppShell.vue`), `WorkSlotEvidence.vue` (new, lazy),
  `WorkDayDetailDialog.vue`, `WorkDayForm.vue`, `UpcomingWorkDays.vue`, `app/pages/calendario/index.vue`, `usePulse`,
  `useWorkCalendar`, `messages.ts`, `form-schemas.ts`.
- **Tests**: unit, component and e2e of the calendar and the pulse.
- **Docs**: `AGENTS.md` (Calendario), the two earlier `work-calendar` specs.
