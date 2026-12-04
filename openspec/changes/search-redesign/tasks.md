# Tasks

Work happens on `development` as asked (AGENTS.md's usual branch would be `search-redesign`). Specs:
`specs/search-panel/spec.md`, `specs/mobile-navigation/spec.md`; decisions `D1`–`D10`: `design.md`. Browser checks use
`bun run dev` with `.env.development` only, run no destructive step and avoid sign-in storms (Neon Auth lockout); e2e
runs leave ~5 min between them.

## 1. Server: text and kind filters

- [x] 1.1 `shared/validation/files.ts`: `fileKindList()` (comma list of `folder` + file categories, distinct, ≤ 6) used
      as `type` in `listQuery` and `searchQuery`; `listQuery` gains `q` (`str({ min: 0, max: 100 })`). Export
      `FILE_KINDS`/`FileKind`. Unit tests in `test/unit` for valid, repeated, unknown and empty lists.
- [x] 1.2 `server/utils/search.ts`: `likePattern(q)` / `textMatch` (moved from `files/search.get.ts`); `server/utils/files.ts`: `kindFilters(kinds)`
      (`{ includeFolders, categories }`, D4). `files/search.get.ts` and `folders/[id]/children.get.ts` apply them; children
      gains `q` (name `ILIKE`, files and subfolders). Unit tests: single `type` unchanged, `folder` only, folder + category,
      several categories, children `q`.
- [x] 1.3 `q` on paginated lists (D4): `songHistoryQuery` + `listSongHistory` (title or artist), `youtubeHistoryQuery` +
      `listHistory` (title or channel), `usersQuery` + `users/index.get.ts` (name or e-mail), `activity.get.ts` (actor or
      target label). Unit tests per endpoint (match, escape of `%`/`_`, guards unchanged).
- [x] 1.4 `GET /api/calendario/buscar` + `searchWorkDays` in `work-days.ts` (D4); `shared/validation/calendar.ts`
      `workDaySearchQuery`; type `WorkDaySearchPage` in `shared/types/api.ts`; architecture count 9 → 10. Unit tests:
      match, keyset across pages, 401/403 guard (editor allowed).
- [x] 1.5 Migration `drizzle/0018_*` (custom SQL, trigram GIN indexes listed in D4, `IF NOT EXISTS`) and journal entry.
      **For a person**: `bun run db:migrate` and `db:migrate:prod` (the e2e setup already applied it to the test branch).
- [x] 1.6 Group verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:coverage`.
      No UI changed in this group, so browser checks happen in group 3.

## 2. Search panel

- [x] 2.1 `app/utils/search-text.ts` (`matchesText`, `normalizeSearch`) and `app/utils/search-areas.ts` (areas,
      categories, route → area, default mode; D2/D3) with unit tests.
- [x] 2.2 Composables: `usePageSearch` + `usePageSearchContext` (D5), `useSearchResults` (sources, grouping, debounce,
      abort, pagination, states; D4/D8), `useSearchReveal` (D6), `useFindInPage` (D7). Open state, mode, tags, active option
      and keys live in `AppTopbar` (field) and the lazy `SearchPanel` (body), so the heavy part stays out of the route chunk.
- [x] 2.3 Components `app/components/search/`: `SearchPanel.vue` (lazy body), `SearchCategoryTags.vue`,
      `SearchResults.vue`, `SearchFindBar.vue`; `AppTopbar.vue` becomes the combobox host (D1, keyboard inset with focus
      anywhere in the region); `messages.search`; `::highlight()` styles in `globals.css`.
- [x] 2.4 Component tests: combobox ARIA and keys, open/close rules (focus, `/`, Escape, outside, navigation), default
      and kept mode, tags OR/none, states (prompt, loading, empty, error + retry, content), «Mostrar más resultados»,
      Enter in each mode, find in page with a fake `CSS.highlights`, keyboard inset. Update `pages-app.spec.ts`
      topbar tests to the new behavior.
- [x] 2.5 Group verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:coverage`;
      browser check of the panel at 360 px and ≥ 1280 px, dark and light (prompt, Global results, tags, find in page on
      Mi perfil, keyboard only, console clean).

## 3. Page synchronization and reveal

- [x] 3.1 `FileExplorer.vue`: `buscar` (folder-scoped), `type` as kind list with a «Carpetas» filter button, context for
      the panel (D5). Component test.
- [x] 3.2 Peticiones: `usePrayerFilters` applied search = `usePageSearch().text`, panel context (dates, order),
      `data-search-hit` on request and collection cards, collection row filtered with `matchesText`. Component tests.
- [x] 3.3 Canciones and YouTube: main history `q`, collection/playlist rows filtered in the browser, `data-search-hit`
      on collection and playlist cards. Component tests.
- [x] 3.4 Solicitudes, Papelera (browser filter), Usuarios (`q`, page reset), Actividad (`q` + context): `data-search-hit`
      and `SearchEmptyState`. Calendario: `data-search-hit` on events, reveal after `?fecha=`. Component tests.
- [x] 3.5 `PageSearchNotice` in `AppShell` (D5). Component test.
- [x] 3.6 Group verification: typecheck, unit, nuxt, coverage; browser check at 360 px and ≥ 1280 px, dark and light, of
      every area's «Esta página» (content, empty, reveal, notice, Peticiones toolbar ↔ panel, folder tags ↔ `?type=`).

## 4. End-to-end, docs and final verification

- [x] 4.1 `test/e2e/search.spec.ts` (D10 list) and updates to e2e that relied on submit-to-`/archivos` where needed.
- [x] 4.2 `AGENTS.md` Known gotchas: search panel contract (areas, `?buscar=`, kind lists, reveal, find in page,
      lazy panel) and the updated mobile-navigation search sentence.
- [x] 4.3 Final verification (Definition of done): `bun run typecheck`, `bun run build`, `bun run test:unit`,
      `bun run test:nuxt`, `bun run test:e2e`, `bun run test:coverage`; browser check at 360 px and ≥ 1280 px in both
      themes (states, focus, console). Report outcomes.

## Verification report (2026-12-03)

- `bun run typecheck`: clean. `bun run test:coverage` (unit + nuxt): 177 files, 2925 tests green; 97.4 % statements,
  93.11 % branches, 95.35 % functions, 98.31 % lines (gate 92 %).
- `bun run build`: done by the e2e setup (`nuxi build`) on every e2e run.
- E2E: full suite 278 tests: 274 passed; the 4 failures were 3 Peticiones selectors made ambiguous by the bar's new live
  region (fixed: scoped to `main`) and one 360 px sheet-width check (345 vs 360 px, a scrollbar gutter with the full
  suite's data). Rerun of `peticiones.spec.ts` + `mobile-navigation.spec.ts` in isolation: 51/51; final
  `search.spec.ts`: 9/9 (after the last fix). Performance budgets (`performance.spec.ts`) passed with the panel.
- **Browser verification deviation**: no dev account was available (it is shared in chat and never stored), so the
  `.env.development` browser pass was replaced by real Chromium runs of `search.spec.ts` against the isolated test branch,
  with screenshots (`SEARCH_SHOTS=1`) at 360 px and 1280 px in `cloudy` and `cloudy-light`: prompt, Global results with
  tags, folder page with notice and `?type=` buttons, empty state, find-in-page highlights. Bugs found this way and fixed
  with regression tests: no search when the panel mounted with text already typed; text typed before the panel loaded
  not reaching `?buscar=`; a click on the focused field not reopening the panel; the calendar ignoring a new `?fecha=`;
  narrow phone panel; desktop tags cut off. Still to do by a person with dev data: a pass on a real phone with the virtual
  keyboard (headless Chromium has none; the keyboard inset and panel height are covered by component tests).
