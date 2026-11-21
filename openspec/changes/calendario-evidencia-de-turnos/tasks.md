# Tasks

## 1. Data, shared rules and server

- [x] 1.1 Schema and migration `0016_work_slot_evidence` (`bun run db:generate`) with the status backfill.
- [x] 1.2 `shared/`: `workSlotStatusInput`, slot `id`, `deriveWorkDayStatus`, `evidenceFolderName`, `evidenceFileName`;
      `status` leaves `workDayInput`; `canSetWorkDayStatus` is assigned-only; types (`WorkDaySlot`, `ActiveWorkDay`, `Pulse`).
- [x] 1.3 `server/utils/work-days.ts`: `setWorkSlotStatus`, `startWorkDay`, `ensureEvidenceFolder`, `dayStatusQuery`,
      id-preserving `updateWorkDay`, `activeWorkDaysQuery`.
- [x] 1.4 Endpoints: `PATCH …/:id/estado` (start the day), `PATCH …/rangos/:slotId/estado`,
      `POST …/rangos/:slotId/evidencia`; pulse returns `activeWorkDays`.
- [x] 1.5 Verification: `bun run typecheck`, `bun run test:unit`.
- [ ] 1.6 **For a person**: apply the migration with `bun run db:migrate` (development) and `bun run db:migrate:prod`
      (production, with the deploy). The test branch is migrated by `bun run test:e2e` itself.

## 2. UI

- [x] 2.1 `usePulse` + `ActiveWorkDayBanner.vue` in `AppShell.vue`.
- [x] 2.2 `WorkDayDetailDialog.vue`: shifts with status, «Iniciar», «Finalizar turno», evidence link.
- [x] 2.3 `WorkSlotEvidence.vue` (lazy): camera, gallery, preview, HEIC conversion, upload, retry.
- [x] 2.4 `WorkDayForm.vue`: no status when scheduling; status for assigned people when editing; ranges keep their id.
- [x] 2.5 `UpcomingWorkDays.vue` and the page: no quick button, shift summary. `useWorkCalendar`: `setSlotStatus`, `startDay`.
- [x] 2.6 Verification: `bun run typecheck`, `bun run test:nuxt`.
- [ ] 2.7 Browser verification at 360 px and 1280 px or wider, dark and light themes (banner, detail per role, evidence
      panel states, forms, list, keyboard focus, console). Pending: needs 1.6 on the development branch.

## 3. Tests

- [x] 3.1 Unit: `api-calendario.spec.ts`, `api-core.spec.ts` (pulse), `validation-calendar.spec.ts`,
      `permissions.spec.ts`, `endpoint-guards.spec.ts`, `architecture.spec.ts`.
- [x] 3.2 Component: `calendar-evidence.spec.ts` (banner, evidence panel), `WorkDayDetailDialog.spec.ts`,
      `WorkDayForm.spec.ts`, `calendar-components.spec.ts`, `pages-calendario.spec.ts`, `form-schemas.spec.ts`,
      `composables.spec.ts`.
- [x] 3.3 E2E: `test/e2e/calendar.spec.ts` (banner for a person who is not assigned, start and finish with a fixture
      photo in the event's folder, no finish without photo, admin not assigned gets 403, edit keeps shift and photo).
- [x] 3.4 Verification: `test:unit`, `test:nuxt`, `test:coverage` (97.58 / 93.7 / 95.14 / 98.34) and
      `test:e2e -- test/e2e/calendar.spec.ts` (13 of 13). The full e2e suite was not run for this change.

## 4. Docs

- [x] 4.1 `AGENTS.md` (Calendario).
- [x] 4.2 Reconcile the status wording of `calendario-dias-de-trabajo` and `calendario-estado-editores` specs.
- [ ] 4.3 `openspec validate calendario-evidencia-de-turnos --strict`: not run, the CLI is not installed in this checkout.
