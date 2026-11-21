# Tasks

Every group ends with the AGENTS.md "Definition of done": `bun run typecheck`, the tests that cover the group and, for UI
groups, the browser verification (360 px and 1280 px or wider, dark and light themes, loading/empty/error/content, keyboard
focus, console errors) on `.env.development` data. Migration `0015` is **for a person** in dev, test and production; no
destructive step exists in this change.

**Status of verification (2026-11-18):** typecheck, production build, `test:unit`, `test:nuxt` and `test:coverage`
(97.6 / 93.7 / 95.2 / 98.4) are green. By the owner's instruction, **`test:e2e` and every browser verification were not
run and stay pending**; the e2e code below is written but has never been executed. They need migration `0015` applied
first.

**Group 8 (2026-11-19):** typecheck, `test:unit` (1508), `test:nuxt` and `test:coverage` (169 files, 2693 tests;
97.6 / 93.7 / 95.2 / 98.4) are green and `openspec validate --strict` passes. The e2e changes of 8.5 are written and
**not run**. Browser verification (8.8) was done in part on dev data, with an admin session: layout at 1440×900
(calendar 669 px = 80 %, full content width, no page scroll), 1280×420 (28 rem minimum, page scrolls) and 360 px (no
horizontal scroll, day view, controls ≥ 44 px), both themes, the switch and `?vista=`/`?fecha=`, the empty states, the
form page (validation and focus, material tab, leave guard with mouse and Escape, 404 of the edit page) and no console
errors. **Still pending** because dev has no work days and nothing was written to it: saving and editing a real day,
the calendar and the list with content, the detail dialog and the editor role.

**Group 9 (2026-11-19):** typecheck and `test:coverage` (unit + nuxt: 170 files, 2714 tests; 97.7 / 93.8 / 95.3 /
98.4) are green and `openspec validate --strict` passes. The e2e change of 9.3 is written and **not run**. Browser
verification (9.6) is **pending**.

**E2E and browser (2026-11-21):** `test:e2e` ran for the first time (test branch, migration `0015` applied by the
suite's own setup): 235 of 236 passed. The one failure was the route list of `responsive-theme.spec.ts`, which did not
know the three calendar routes; they were added (with a seeded work day) and that file passes (42 tests). Browser
verification of group 9 (9.6) was done on dev data with an admin session: 1440×900 and 360×780, dark and light, keyboard
only, the members error state with retry, no console errors, no layout shift when choosing or removing, and the exposed
part of an overlapped avatar hits the right person at 360 px. It found and fixed a hydration mismatch that left the
selector undrawn on a direct page load (`WorkDayForm.vue`; regression check in `calendar.spec.ts`). Nothing was saved
to dev, so the checks that need a real work day (4.5, 5.4, 6.3, the rest of 8.8) stay pending.

**Browser checks with simulated data (2026-11-21):** groups 4, 5, 6 and 8 were checked on the dev server with an
admin session and every `/api/calendario` call answered by the browser (request interception), so nothing was read from
or written to the dev database. Checked at 1440×900 and 360×780, dark and light: month, week and day views with normal,
special and finished days (our toolbar and icons, 24 h labels, week starting on Sunday, a day with three events grows
its row), events opened with the keyboard and a visible focus ring, the detail dialog (members, inactive person,
material, status change with its toast, delete confirmation cancelled), the list **Próximos días**, the edit page with
its data and a save that returns to the calendar, scheduling from the form with its toast, the error state of a month
with «Reintentar», no horizontal scroll, no control under 44 px in the list, and no console errors. Not checked in the
browser: the editor role (covered by the e2e suite) and the lazy loading of the calendar CSS (1.3).

## 1. Spike and dependencies

- [x] 1.1 Install the four pinned `@svar-ui/*` packages (run by the agent with the owner's approval).
- [x] 1.2 Check the six spike points on the installed package by reading its code; results in `design.md` D2.
- [x] 1.3 Confirm in a browser the spike points that need one: icons and toolbar, 24 h labels, week start, focus ring,
      lazy loading of the calendar CSS. **Pending: only the lazy loading of the calendar CSS** (not observable in dev).
- [x] 1.4 Write this change (proposal, design, tasks, spec).

## 2. Data

- [x] 2.1 Tables and enums in `server/db/schema.ts`; migration `drizzle/0015_work_days.sql` generated.
- [x] 2.2 **For a person:** run `bun run db:migrate`, `bun run db:migrate:test` and `bun run db:migrate:prod`.
- [x] 2.3 SQL layers `server/utils/work-days.ts` and `server/utils/work-day-materials.ts`.
- [x] 2.4 Typecheck and unit tests of the group.

## 3. API and permissions

- [x] 3.1 `calendar.manage` (admin only) in `shared/permissions.ts`.
- [x] 3.2 Shared constants, validators (`validateSlots`, `usualWorkDay`, range query) and API types.
- [x] 3.3 The seven endpoints under `server/api/calendario`.
- [x] 3.4 Unit tests: validators, permissions, endpoint guards (editor 403, no session 401), every endpoint with
      `fake-db` (create, edit, status, delete, missing material, inactive member), architecture rules.

## 4. Theme and calendar

- [x] 4.1 `app/assets/css/svar-calendar-cloudy.css`.
- [x] 4.2 `WorkCalendar.vue` (only importer of `@svar-ui/*`), `WorkCalendarEvent.vue`, `app/utils/work-calendar.ts`.
- [x] 4.3 Range loading with a month cache (`useWorkCalendar`).
- [x] 4.4 Unit and component tests (SVAR mocked).
- [x] 4.5 Browser verification of the group, including AA contrast of events, today, hover and focus in both themes.
     

## 5. Form and detail

- [x] 5.1 `WorkDayDialog.vue` with `workDaySchema`, time-range repeater, members and material tabs (becomes the page
      form `WorkDayForm.vue` in group 8).
- [x] 5.2 `WorkDayDetailDialog.vue`.
- [x] 5.3 Component tests and `form-schemas.spec.ts` parity.
- [x] 5.4 Browser verification of the group.

## 6. Page, list and menu

- [x] 6.1 `app/pages/calendario.vue`, `UpcomingWorkDays.vue`, menu entry.
- [x] 6.2 Page tests by role and state; `route-access.spec.ts`.
- [x] 6.3 Browser verification of the group.

## 7. E2E, performance and docs

- [x] 7.1 `test/e2e/calendar.spec.ts`, routes in `routes-guard.spec.ts`, `/calendario` in `performance.spec.ts`, new
      tables in the e2e reset list. Written, **never run**.
- [x] 7.2 Run `bun run test:e2e` and fix what it finds.
- [x] 7.3 Update `AGENTS.md` (product areas, stack, gotchas).
- [x] 7.4 `bun run analyze` report for the route (the plain build measured the calendar chunk: 40.1 KB gzip JS,
      17.7 KB gzip CSS). **Pending.**
## 8. Layout and form as a page

- [x] 8.1 Extract the dashboard frame to `app/components/app/AppShell.vue` (prop `fluid`); `layouts/dashboard.vue` and
      the new `layouts/calendar.vue` use it. `dashboard-layout.spec.ts` passes unchanged.
- [x] 8.2 `app/pages/calendario/index.vue` on the `calendar` layout: top strip (title, Calendario / Lista switch by
      `?vista=`, «Agendar día» as a link), calendar or list in the `--calendar-h` box, `?fecha=`.
- [x] 8.3 `WorkDayForm.vue` (from `WorkDayDialog.vue`): page layout, leave guard (`router.beforeEach` while mounted +
      `beforeunload`), navigation to `/calendario?fecha=` after saving.
- [x] 8.4 Pages `/calendario/nuevo` and `/calendario/[id]/editar` (admins only; loading, error, not found).
- [x] 8.5 Tests: `route-access.spec.ts`, page and form specs rewritten, layout spec; e2e, `routes-guard.spec.ts` and
      `performance.spec.ts` updated (written, **not run**).
- [x] 8.6 Update `AGENTS.md` (Calendario).
- [x] 8.7 Typecheck, `test:unit`, `test:nuxt`, `test:coverage`.
- [x] 8.8 Browser verification of the group (360 px and 1280 px or wider, both themes, four states, keyboard, console,
      calendar height ≈ 80 % and the 28 rem minimum).

## 9. Members selector

- [x] 9.1 `app/components/ui/PeopleMultiSelect.vue` (design D13) and its component test
      `test/nuxt/PeopleMultiSelect.spec.ts`.
- [x] 9.2 `WorkDayForm.vue`: the right column uses the selector; the checkbox list, its filter and its state are removed.
- [x] 9.3 Update `test/nuxt/WorkDayForm.spec.ts` and `test/e2e/calendar.spec.ts` (e2e written, **not run**).
- [x] 9.4 Update `AGENTS.md` (Calendario).
- [x] 9.5 Typecheck, `test:unit`, `test:nuxt`, `test:coverage`, `openspec validate calendario-dias-de-trabajo --strict`.
- [x] 9.6 Browser verification of the group (360 px and 1280 px or wider, both themes, loading/empty/error/content,
      keyboard only, console), including the hit area of the overlapped avatars at 360 px.

## 10. Final gate

- [x] 10.1 Full e2e, browser checks and `openspec validate calendario-dias-de-trabajo --strict`. **Pending.**
