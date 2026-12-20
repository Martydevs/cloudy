# Proposal

## Why

The dashboard's only search is the «Buscar archivos» field in the top bar (the floating bottom bar below `lg`). It always
navigates to `/archivos?q=…`, whatever page the person is on: on Peticiones, Canciones, Usuarios or Solicitudes there is
no way to find a record that is not already on screen, and on a profile or a detail page there is no way to find a word.
Each area has grown its own lists (several of them paginated), so "scroll until you see it" no longer works. The team
asked for one search panel that understands where they are (handoff `openspec/changes/search-redesign-plan.md`).

## What Changes

- **Search panel**: the top-bar field becomes the input of an accessible panel (WAI-ARIA combobox with a listbox of
  results) that opens on focus, `/` or typing. It keeps the field's place (the floating bar below `lg`, the sticky header
  from `lg`), its `/` shortcut and its virtual-keyboard handling; below `lg` the panel opens above the bar, from `lg`
  below the header. Before any text it shows a search prompt for the current mode, never a list of command shortcuts.
- **Two modes**, a radio pair at the top of the panel:
  - **Global**: files and folders of the whole drive (today's `/api/files/search`), shown in the panel; choosing a
    result opens it, and Enter without a chosen result opens the full results page `/archivos?q=…` (today's behavior).
  - **Esta página**: the records of the current dashboard area, including records the page has not loaded yet
    (server search where the page is paginated). On folder pages it searches the folder's direct children only. On
    pages without a searchable collection (Inicio, Mi perfil, detail pages, forms) it becomes **find in page**: visible
    text matches are highlighted, with a count and «Anterior» / «Siguiente».
- **Category tags**: colorized toggle tags under the modes act as a secondary filter, showing only the categories of the
  current mode and page (e.g. Carpeta, Imagen, Video, Audio, Presentación, Documento in the drive; Petición and Colección
  in Peticiones; Canción and Colección in Canciones). Several selected tags match any of them; none selected matches all.
  Each tag has an icon, a text label and a check mark when pressed, so color is never the only cue.
- **Panel and page stay in sync**: in «Esta página» the typed text is the page's own search filter (URL `?buscar=`, or
  the existing Peticiones search box) and the page list shows the same matches; on folder pages the tags are the page's
  type filter (`?type=`, now a list that can include folders). The panel always applies the page's other filters (folder,
  Peticiones dates and order, Solicitudes tab, Actividad actor and action). Records with their own page open it; the rest
  are revealed (scrolled into view and focused) in the filtered page. A notice «Filtrando por «…»» with «Quitar filtro»
  appears on filtered pages that have no search box of their own.
- **Server**: `q` (text) is added to the paginated lists that lack it (folder children, Canciones and YouTube histories,
  Usuarios, Actividad), `type` becomes a list of kinds in the drive endpoints, and a new `GET /api/calendario/buscar`
  searches work days by title across all dates. Full (unpaginated) lists are filtered in the browser. Migration `0018`
  adds trigram indexes for every newly searched column.

### Out of scope

- Searching every product area from Global mode (Global stays drive-wide, as agreed in the handoff).
- Accent-insensitive matching outside Peticiones (the drive search is accent-sensitive today; the new searches follow it).
- Searching inside file contents, lyrics, transcripts, comments, YouTube download history or generated prayer images.
- Recent searches, saved searches, suggestions, ranking by relevance or command shortcuts in the panel.
- Find in page inside form field values (only visible text is matched) and inside open dialogs.
- Changing role rules: every search uses the guards of the list it searches (Usuarios and Actividad stay admin-only).

### New dependency (AGENTS.md principle II)

None. The panel follows the in-house combobox of `PeopleMultiSelect`, find in page uses the browser's CSS Custom
Highlight API (no DOM rewriting, no library), and the server uses `pg_trgm`, already installed by migration `0000`.

## Capabilities

### New Capabilities

- `search-panel`: the top-bar search panel, its Global and current-page modes, category tags, find in page, result
  navigation and the synchronization between the panel and each page's filters.

### Modified Capabilities

- `mobile-navigation` (change `mobile-bottom-navigation`): the requirement «Search keeps working from the bar» now
  opens the panel instead of navigating on every submit (Global + Enter still reaches `/archivos?q=…`).

## Impact

- **UI (new)**: `app/components/search/SearchPanel.vue`, `SearchResults.vue`, `SearchFindBar.vue`,
  `SearchCategoryTags.vue`, `PageSearchNotice.vue`, `SearchEmptyState.vue`; `app/composables/useSearchResults.ts`,
  `usePageSearch.ts`, `useFindInPage.ts`, `useSearchReveal.ts`; `app/utils/search-areas.ts`, `search-sources.ts`,
  `search-text.ts`.
- **UI (modified)**: `AppTopbar.vue`, `AppShell.vue`, `FileExplorer.vue`, `usePrayerFilters.ts`, `PrayerCard.vue`,
  `PrayerCollectionRow.vue`, `SongCollectionRow.vue`, `YoutubePlaylistRow.vue`, `useSongHistory.ts`,
  `useYoutubeHistory.ts`, `solicitudes.vue`, `usuarios.vue`, `actividad.vue`, `papelera.vue`, `WorkCalendarEvent.vue`,
  `app/utils/messages.ts`, `app/assets/css/globals.css`.
- **Server**: `shared/validation/core.ts` (`searchText`), `shared/validation/files.ts` (`type` as kind list), the endpoints
  `files/search`, `folders/[id]/children`, `songs/history`, `youtube/history`, `users`, `activity`, new
  `calendario/buscar`; `server/utils/search.ts` (new), `work-days.ts`, `songs.ts`, `youtube-videos.ts`, `files.ts`; migration
  `drizzle/0018_*` (indexes only, for a person to apply to dev/test/prod).
- **Tests**: unit tests for every changed endpoint and the shared matchers; component tests for the panel, tags, find in
  page, page sync and reveal; `test/e2e/search.spec.ts` (new) plus updates where tests assert the old submit behavior.
- **Performance**: the panel's results, tags and find bar are lazy components loaded on first open; the top bar keeps
  only the input. The 250 KB per-route budget is checked by `test/e2e/performance.spec.ts`.
- **Docs**: `AGENTS.md` (Known gotchas: search panel contract, `?buscar=`, kind lists, find in page).
