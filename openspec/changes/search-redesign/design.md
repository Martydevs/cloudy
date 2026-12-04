# Design

## Context

See `proposal.md` for motivation. What exists today and shapes the approach:

- `AppTopbar.vue` is one `<header>` (floating bar below `lg`, sticky header from `lg`) with a `<form role="search">` and
  one `input[type=search]` «Buscar archivos». Submit always navigates to `/archivos?q=…`; `/` focuses the field outside
  text fields; while the field is focused it sets `--keyboard-inset` from `window.visualViewport` so the bar rises above
  a virtual keyboard. `--mobile-nav-h` is published from the header's height.
- The only text searches are `GET /api/files/search` (`files.name`/`folders.name` `ILIKE`, trigram GIN indexes from
  migration `0000`, files keyset by `filesKeyset`, folders capped at 20 on the first page and skipped with `type` or a
  cursor) and `GET /api/peticiones` (`q` over sender name + note, accent-folded `LIKE`, keyset by approval date, 12 per page).
- Only Archivos keeps filters in the URL (`?q=` = global results view, `?type=` one file category, `?sort=`, `?dir=`).
  Peticiones keeps them in local refs (`usePrayerFilters`), Solicitudes (`tab`), Actividad (`actor`, `action`), Usuarios
  (`page`) and YouTube (`useState('youtube-section')`) in local or shared state.
- Paginated lists without text search: folder children (keyset, 60), Canciones history (keyset, 24), YouTube history
  (keyset, 24), Usuarios (offset, 20 on the page), Actividad (id cursor, 50). Full lists: Papelera, Solicitudes (≤ 200 per
  status), song collections, prayer collections, YouTube playlists. Calendar lists by date range (≤ 62 days).
- `test/unit/architecture.spec.ts`: work-day tables only in `work-days.ts`/`work-day-materials.ts`, `server/api/calendario`
  has exactly 9 files and its endpoints never import drizzle; prayer tables only in their utils; every endpoint calls
  `requireRole`/`requireActive` (`endpoint-guards.spec.ts`).
- `PeopleMultiSelect.vue` already implements the APG «combobox with listbox popup» in house (focus stays in the input,
  `aria-activedescendant`, hidden `role="status"` announcements).
- Shared `useFetch` keys: `songs-history`, `youtube-history`, `prayer-requests`, collection and playlist lists are also
  read by pickers ("add to collection"), so a page filter must never change a shared list that a picker reads.

## Goals / Non-Goals

**Goals:**

- One search entry point, in the same place and with the same keyboard and virtual-keyboard behavior as today.
- A single, declarative description of every searchable area (categories, sources, how a result opens), so adding an
  area is data plus one adapter, not a new component.
- Panel and page never disagree: the page's filters constrain the panel, the panel's text is the page's filter.
- No new dependency, no new table, no binary through functions, per-route JS budget kept.

**Non-Goals:** everything listed under "Out of scope" in `proposal.md`.

## Decisions

### D1. The panel is a non-modal combobox popup anchored to the bar, not a `<dialog>`

The input stays in `AppTopbar` and becomes `role="combobox"` (`aria-expanded`, `aria-controls` → the results listbox,
`aria-activedescendant`, `aria-autocomplete="list"`). The panel is rendered right after the input inside the same
`<form role="search">`, as a positioned box: `absolute inset-x-0 bottom-full mb-2` below `lg` (above the floating bar),
`lg:top-full lg:bottom-auto lg:mt-2` from `lg`, `max-w-xl` like the field, `z-40`, `bg-base-100 border-base-300
shadow-xl rounded-box`. Its max height is computed in JS from the visual viewport (space between the top of the visual
viewport and the bar, minus 1 rem below `lg`; `min(70dvh, 36rem)` from `lg`), so the virtual keyboard never covers it.

*Why not a `<dialog>`*: a modal would take the input out of the bar (a second search field, which the mobile-navigation
spec forbids), would steal the virtual keyboard from the bar and would hide the page that the panel is filtering live.
*Alternative considered*: `BottomDrawer` on phones — rejected for the same reasons.

Focus and dismissal: focus stays in the input while typing and moving through results (↓/↑/Home/End, Enter opens the
active result). The mode radios, tags, «Mostrar más resultados» and the find buttons are normal tab stops after the input.
Escape anywhere in the search region closes the panel and returns focus to the input; the panel also closes on a pointer
down outside the region (`onClickOutside`), on focus leaving the region (`focusout` with `relatedTarget` outside) and on
navigation (`router.afterEach`). It opens on input focus, on `/` and on typing. The keyboard-inset logic keeps working
and now follows focus anywhere in the search region (`useFocusWithin`), not only the input.

### D2. Area registry (`app/utils/search-areas.ts`)

A pure module maps a route to a `SearchArea`:

```ts
interface SearchArea {
  id: AreaId                 // 'drive' | 'archivos' | 'peticiones' | 'canciones' | 'youtube' | 'solicitudes'
                             // | 'usuarios' | 'actividad' | 'papelera' | 'calendario' | 'find'
  label: string              // «Peticiones», «Esta carpeta», …  (mode description)
  categories: SearchCategory[]   // tags offered in this area (none shown when < 2)
  syncsPage: boolean         // the text is the page's filter (`?buscar=` or an own control)
  pageControl: boolean       // the page shows the text in its own box (no PageSearchNotice)
}
```

Route → area: `/archivos` and `/archivos/:folderId` → `archivos`; `/peticiones` → `peticiones`; `/canciones` →
`canciones`; `/youtube` → `youtube`; `/solicitudes`, `/usuarios`, `/actividad`, `/papelera`, `/calendario` → same name;
every other dashboard route (Inicio, Mi perfil, `/archivos/ver/:id`, `/canciones/:id`, `/youtube/:id`,
`/peticiones/generaciones/:id`, `/calendario/nuevo`, `/calendario/:id/editar`) → `find`. Global mode always uses `drive`.
Roles are not re-checked here: a person only reaches admin pages through the route guard, and every source calls an
endpoint that enforces its own role.

Default mode: «Esta página» when the area is a collection area (not `find`), otherwise Global. A mode picked by hand is
kept until the route path changes. `/archivos?q=…` (the global results view) opens in Global with that text.

### D3. Categories, tags and colors

Category ids and their presentation live once in `search-areas.ts` (`label`, lucide `icon`, daisyUI color token):

| Category | Label | Icon | Token | Areas |
|---|---|---|---|---|
| `folder` | Carpeta | `lucide:folder` | warning | drive, archivos, papelera |
| `image` | Imagen | `lucide:image` | info | drive, archivos |
| `video` | Video | `lucide:film` | accent | drive, archivos, youtube |
| `audio` | Audio | `lucide:music-2` | success | drive, archivos |
| `presentation` | Presentación | `lucide:presentation` | secondary | drive, archivos |
| `document` | Documento | `lucide:file-text` | primary | drive, archivos |
| `file` | Archivo | `lucide:file` | info | papelera |
| `prayer` | Petición | `lucide:hand-heart` | secondary | peticiones |
| `collection` | Colección | `lucide:library` | primary | peticiones, canciones |
| `song` | Canción | `lucide:music` | success | canciones |
| `playlist` | Lista | `lucide:list-video` | info | youtube |
| `submission` | Solicitud | `lucide:inbox` | — | solicitudes (single) |
| `person` | Persona | `lucide:user` | — | usuarios (single) |
| `activity` | Actividad | `lucide:activity` | — | actividad (single) |
| `workday` | Día | `lucide:calendar-days` | — | calendario (single) |

Tags are toggle buttons (`aria-pressed`) in `role="group" aria-label="Filtrar por categoría"`, full-height `btn` with
`rounded-full` (≥ 44 px, never `btn-sm`), a colored dot (`bg-<token>`, decorative) + icon + label in `base-content`.
Pressed: `btn-soft btn-primary` + a `lucide:check` replacing the dot. So the meaning is in the text and the check; the
color is an extra cue and no colored text sits on `base-100` (no `text-warning` contrast problem in the light theme).
Selection semantics: none selected = all categories; several = any of them (OR). Each result row shows its category as
a small `badge badge-ghost` with the same dot and label, only in areas with ≥ 2 categories.

### D4. Sources and data per area

Every area has one or more *sources*; a source covers some categories and returns pages of hits
`{ id, category, title, detail?, to?, reveal? }`. Results are grouped by source with a heading; «Mostrar más
resultados» loads the next page of every source that still has one. Sources:

| Area | Source → endpoint | Match | Pagination | Page filters applied |
|---|---|---|---|---|
| drive (Global) | `GET /api/files/search?q&type=<kinds>` | file/folder name `ILIKE` | files keyset 60; folders ≤ 20 on page 1 | — |
| archivos | `GET /api/folders/:id/children?q&type=<kinds>` | direct children name `ILIKE` | same as page | folder, sort |
| peticiones | `GET /api/peticiones?q&from&to&dir` | existing (name + note, accent-folded) | keyset 12 | dates, order |
| peticiones | `GET /api/peticiones/colecciones` (full list) | name, in the browser | local, 20 | — |
| canciones | `GET /api/songs/history?q` | title or artist `ILIKE` | keyset 24 | — |
| canciones | `GET /api/songs/collections` (full) | name, in the browser | local, 20 | — |
| youtube | `GET /api/youtube/history?q` | title or channel `ILIKE` | keyset 24 | — |
| youtube | `GET /api/youtube/playlists` (full) | name, in the browser | local, 20 | — |
| solicitudes | `GET /api/submissions?status` (full per tab) | sender name or note, in the browser | local, 20 | tab |
| usuarios | `GET /api/users?q&page` | name or e-mail `ILIKE` | offset 20 | — |
| actividad | `GET /api/activity?q&actor&action` | actor or target label `ILIKE` | id cursor 50 | actor, action |
| papelera | `GET /api/trash` (full) | name, in the browser | local, 20 | — |
| calendario | `GET /api/calendario/buscar?q&cursor` (new) | title `ILIKE`, all dates | keyset (date desc, id) 20 | — |

Browser-side matching (`matchesText` in `app/utils/search-text.ts`) is the same rule as `ILIKE '%q%'`: trimmed, case-
insensitive substring (`toLocaleLowerCase('es')`). Full lists are fetched once per panel opening through `useApi()` (not
the pages' `useFetch` keys, so pickers are untouched) and paginated locally by 20.

Server `q` is `searchText()` (`shared/validation/core.ts`: optional, trimmed, ≤ 100, empty = no filter), escaped for
`LIKE` with the existing `\`/`%`/`_` rule, shared as `likePattern(q)` / `textMatch(q, columns)` in `server/utils/search.ts`
(moved from `files/search.get.ts`). New indexes (migration `0018`, custom SQL
like `0000`'s trigram indexes): `songs(title)`, `songs(artist)`, `youtube_videos(title)`, `youtube_videos(channel)`,
`profiles(name)`, `profiles(email)`, `activity_log(actor_label)`, `activity_log(target_label)`, `work_days(title)`, all
`USING gin (… gin_trgm_ops)`. Applying the migration to dev, test and prod is a step for a person.

`type` in `listQuery`/`searchQuery` becomes a comma list of kinds (`folder` + the five file categories, distinct, ≤ 6;
`fileKindList()` in `shared/validation/files.ts`). Semantics, the same in both endpoints: empty = everything; folders are
listed iff the list is empty or contains `folder` (and only on the first page, as today); files are listed iff the list
is empty or contains a file category, filtered with `category IN (…)`. A single `type=image` behaves exactly as today.

`GET /api/calendario/buscar` (editor): `searchWorkDays(q, cursor)` in `work-days.ts` (`work_days.title ILIKE`, order
`date desc, id desc`, limit 20, keyset `{ v: date, id }` through `server/utils/pagination.ts`), answering
`{ items: { id, title, date, kind, status }[], nextCursor }`. The architecture test's file count becomes 10.

### D5. Page synchronization (`usePageSearch`)

`usePageSearch()` exposes the page's search text as a writable computed over `route.query.buscar` (write =
`router.replace`, merged with other pending query changes like `FileExplorer.setQuery`; empty removes the key). The
panel writes it in «Esta página» after the 300 ms debounce, the same pause Peticiones already uses; clearing writes at
once. Global mode never writes it. On navigation the panel's text is re-read from the new route (`buscar`, or `q` on
`/archivos`).

Per area:

- **archivos**: `FileExplorer` reads `buscar` (folder-scoped name filter → `children?q=`) and `type` as a kind list
  (`parseKinds`). The panel's tags in this area *are* `?type=`. The page's filter row gains «Carpetas»; a button still
  selects only its kind, and several pressed buttons show a multi-kind filter set from the panel. `?q=` (global results
  view) keeps precedence over `buscar`; writing `buscar` from the panel removes `q`.
- **peticiones**: `usePrayerFilters` keeps its local raw `q` (the toolbar box) but its applied `search` is now
  `usePageSearch().text`: the toolbar writes it after its debounce, the panel writes it directly, and a change from the
  URL updates the box. Its dates and order go into the panel's request source (via `usePageSearchContext`, below).
- **canciones / youtube**: the main history composables (`SONG_HISTORY_KEY`, `youtube-history`, not the «recent» variants)
  add `q` to their query. Collection and playlist rows filter their already-loaded full list in the browser with
  `matchesText`; their shared `useFetch` data is never filtered.
- **solicitudes / papelera**: the page filters its full list in the browser with `matchesText`.
- **usuarios / actividad**: the page adds `q` to its request (Usuarios resets to page 1 when it changes).
- **calendario**: no page filter (a date grid has nothing to narrow); results open the day (D6).

`usePageSearchContext(area, getter)` lets a page publish the extra filters the panel must apply (Peticiones dates and
order, Solicitudes tab, Actividad actor and action, the Archivos folder id and sort). It is a client-only module-level
`shallowRef` set in `onMounted` and cleared in `onScopeDispose` (never SSR state, so no cross-request leak).

Filtered pages without their own search box render `PageSearchNotice` (in `AppShell`, above the page slot):
«Filtrando por «texto»» + «Quitar filtro» (clears `buscar`), `role="status"`. Each filtered list's empty state becomes
`SearchEmptyState` («Nada coincide con «texto»», «Prueba con otra palabra o quita el filtro.», «Quitar filtro»).

### D6. Opening a result

- Records with their own page navigate: folder → `/archivos/:id`, file → `/archivos/ver/:id`, song → `/canciones/:id`,
  video → `/youtube/:id`, work day → `/calendario?fecha=<date>` then reveal of its event.
- Other records (petición, colección, lista, solicitud, persona, actividad, papelera item) are **revealed**: the panel
  closes, the page is already filtered by the same text (D5), and `useSearchReveal` waits (MutationObserver, ≤ 5 s) for
  `[data-search-hit="<category>:<id>"]` inside `#contenido`, scrolls it into view (`block: 'center'`, instant under reduced
  motion), focuses its first focusable descendant (or the element itself with `tabindex="-1"`) and outlines it for 2 s
  (`outline-primary`). If the record is not on the page's loaded part (e.g. beyond the first page of a long filtered list),
  focus moves to `#contenido` and a toast says «Está más abajo en la lista: desplázate para verlo».
- Enter with no active result: Global → `/archivos?q=<text>` (today's behavior); «Esta página» → closes the panel and
  focuses `#contenido` (the page is already filtered); find in page → next match.

### D7. Find in page (`useFindInPage`)

For `find` areas «Esta página» shows `SearchFindBar`: «n de m coincidencias» (`role="status"`), «Anterior» and
«Siguiente» buttons (Enter = next, Shift+Enter = previous). Matches are computed (debounced 150 ms, and again on DOM
changes through a MutationObserver while the panel is open) by walking text nodes of `#contenido` with a `TreeWalker`,
skipping nodes whose element is not rendered (`checkVisibility()`), `aria-hidden`, `script`/`style` and form fields. Each
match is a `Range`, registered in `CSS.highlights` as `cloudy-find` and the current one as `cloudy-find-current`, styled
in `globals.css` with `::highlight()` using `--color-warning`/`--color-warning-content` and
`--color-primary`/`--color-primary-content` (both themes from tokens). The current match scrolls into view. Without the
Highlight API (old browsers) counting and scrolling still work, only the paint is missing. Highlights are removed when
the panel closes or the text is cleared. No DOM is rewritten, so Vue's patches are never disturbed.

### D8. States, announcements and copy

Inside the panel, per mode: prompt before text («Escribe para buscar en todo el drive» / «… en Peticiones» / «… en esta
página»), loading (`SkeletonList` rows, `aria-busy`), error with «Reintentar» (`ErrorState` compact, copy in
`messages.search`), empty («Nada coincide con «texto»» and, with tags pressed, «Quita filtros de categoría»), content. A
hidden `role="status"` announces «N resultados» (or «Más de N») after each settled search and the find count. All copy
lives in `messages.search`; API errors go through `serverMessage()`.

Requests: one `AbortController` per search; a new keystroke aborts the previous request; results of an aborted or stale
request are dropped (generation counter). Minimum text length is 1 character (trigram indexes help from 3; shorter
patterns are still correct, just slower on large tables, and every list is bounded by its page size).

### D9. Performance and the 250 KB budget

`AppTopbar` keeps only the input, the open/close state and the live region (small). The panel body
(`LazySearchPanel`, results, tags, find bar) is a lazy component behind `v-if="opened"` (set on first open, never unset),
so it is not in any route's initial JS; its chunk is prefetched with `onNuxtReady` like `AppMobileMenu`. Find in page
uses native APIs. Server searches are bounded by page sizes and use trigram indexes. `test/e2e/performance.spec.ts`
keeps asserting the budget.

### D10. Testing

- Unit: `fileKindList`, `matchesText`, `likePattern`, area resolution and category mapping (pure); every changed endpoint
  (`q`, kind lists, guards: no session 401, editor on admin lists 403), `searchWorkDays` and its endpoint.
- Component (`test/nuxt`): combobox ARIA and keyboard, open/close rules, mode switch and defaults, tags (OR, none = all,
  `aria-pressed`, check icon), each state, pagination («Mostrar más resultados»), page sync (`buscar`, `type`), reveal,
  `PageSearchNotice`, find in page with a fake `CSS.highlights`, keyboard inset with focus in the panel.
- E2E (`test/e2e/search.spec.ts`, one `signedInAs` per role per file): Global search opens a file; Enter reaches
  `/archivos?q=`; folder page searches direct children only and keeps `?type=`; overlapping tags; Peticiones panel ↔
  toolbar; a paginated area finds a record not yet loaded; reveal in Solicitudes; Usuarios/Actividad not offered to an
  editor and `GET /api/users?q=` 403 for an editor; no session → 401 on `calendario/buscar`; find in page on Mi perfil;
  360 px panel above the bar with the keyboard focus; 1280 px below the header.

## Risks / Trade-offs

- Live page filtering while typing in «Esta página» means two requests per pause (panel + page) on paginated areas.
  Accepted: both are small, debounced, abortable and indexed; it keeps the page and panel identical.
- Folders in search are capped at 20 (existing). A drive with more matching folders shows the first 20 by name; the
  files list keeps paginating. Documented, unchanged.
- Reveal can miss a record beyond the loaded part of a long filtered list; the toast tells the person to scroll.
- The CSS Custom Highlight API is in all current engines (Chromium 105, Safari 17.2, Firefox 140); older browsers only
  lose the paint.

## Migration Plan

1. Merge with migration `0018` (indexes only, `CREATE INDEX IF NOT EXISTS`). **For a person**: `bun run db:migrate`,
   `bun run db:migrate:test` and `bun run db:migrate:prod`.
2. Nothing to backfill. Rollback = redeploy the previous build; the indexes are harmless to leave.
