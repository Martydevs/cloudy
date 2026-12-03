# Proposal

## Why

On a phone the dashboard's two always-needed controls, «Abrir menú» and the file search, sit in a sticky header at the
top of the screen, the hardest place to reach with a thumb, and the menu is the desktop sidebar sliding in from the
left: a tall single-column list with a teleported account menu that was designed for a 256 px rail, not for a phone.
Everything else the team taps while working (selection bars, the YouTube and Canciones trays) already lives at the
bottom, so navigation is the one thing that still makes people stretch.

## What Changes

- **Floating bottom bar below `lg`**: the existing «Abrir menú» button and the «Buscar archivos» form move together
  into a rounded bar that floats above the bottom safe area, inset from the screen edges, and stays visible while the
  page scrolls. It is the same pair of controls, not a copy: search submission and the `/` shortcut keep working. From
  `lg` the sticky top header is exactly what it is today.
- **Explicit bottom stacking below `lg`**: the bar publishes its occupied height as `--mobile-nav-h`. The YouTube tray
  sits above the bar, the Canciones tray above the YouTube tray, and every selection bar (`SelectionBar`,
  `YoutubeSelectionBar`, `SongSelectionBar`, `PrayerSelectionBar`) above both trays, through the whole range below `lg`
  (their `sm`/`md` side-by-side positions now start at `lg`). Page content gets bottom padding for the bar and the open
  trays, counted once; trays cap their height, scroll inside and collapse so every control stays reachable on a short
  360 px screen.
- **Reusable bottom sheet**: a new content-agnostic `BottomDrawer` (native `<dialog>`), which slides up on open and down
  on close, closes by button, backdrop or Escape, traps focus natively, restores focus to its opener and respects
  reduced motion.
- **Mobile menu**: tapping «Abrir menú» below `lg` opens that sheet with a phone-specific menu: a compact grid of
  labeled icon links (same destinations, role filter, pending badges and active page as the sidebar), followed by
  visible «Mi perfil», theme and «Cerrar sesión» actions. The sidebar is shown only from `lg`.
- **Top of the page below `lg`**: with no top header, toasts and the «Día activo» banner stay at the top of the content;
  the calendar's height calculation accounts for the bottom bar instead of the top header.

### Out of scope

- Desktop (`lg` and above): top header, sidebar, collapse persistence, tray and selection-bar positions are unchanged.
- New destinations, permission rules, search behavior or copy changes beyond the sheet's heading «Menú».
- Server changes: no endpoint, no migration, no API or environment variable.
- Gestures (swipe to open or drag to dismiss) and opening the menu automatically.
- Public and auth layouts (`/upload`, `/login`, `/pendiente`): they have no dashboard header.
- Migrating existing dialogs to `BottomDrawer`; it is only made available.

### New dependency (AGENTS.md principle II)

None. No dependency, external service, migration or API is added. The sheet uses the native `<dialog>` already used by
every dialog in the app, daisyUI's `modal modal-bottom` styles and VueUse composables already installed.

## Capabilities

### New Capabilities

- `mobile-navigation`: how the team reaches the menu, the search and the account actions on screens below `lg` (the
  floating bottom bar, the bottom-sheet menu, their keyboard and motion behavior) and how the bar shares the bottom of
  the screen with the trays and the selection bars.

### Modified Capabilities

- None (`openspec/specs/` has no main specs yet).

## Impact

- **UI (modified)**: `app/components/app/AppShell.vue`, `AppTopbar.vue`, `AppToastStack.vue`,
  `app/layouts/calendar.vue`, `app/components/youtube/YoutubeDownloadTray.vue`,
  `app/components/songs/SongPresentationTray.vue`, `app/components/ui/SelectionBar.vue`,
  `app/components/youtube/YoutubeSelectionBar.vue`, `app/components/songs/SongSelectionBar.vue`,
  `app/components/prayers/PrayerSelectionBar.vue`, `app/assets/css/globals.css`.
- **UI (new)**: `app/components/ui/BottomDrawer.vue`, `app/components/app/AppMobileMenu.vue`.
- **Unchanged but reused**: `app/utils/navigation.ts`, `app/components/app/AppSidebar.vue`, `ThemeToggle.vue`,
  `useAuthClient().logout`, `useOpenModal`/`AppToast`.
- **Tests**: `test/nuxt/dashboard-layout.spec.ts`, `calendar-layout.spec.ts`, `pages-app.spec.ts` and
  `test/e2e/responsive-theme.spec.ts` assert the old checkbox drawer (`input.drawer-toggle`, `.drawer-side`, `inert`)
  and need behavioral replacements; new `test/nuxt/BottomDrawer.spec.ts`, `test/nuxt/AppMobileMenu.spec.ts` and
  `test/e2e/mobile-navigation.spec.ts`.
- **Performance**: the menu content is lazy-loaded behind the first open; the per-route JS budget must not regress
  (`test/e2e/performance.spec.ts`).
- **Docs**: `AGENTS.md` (Known gotchas: bottom stacking contract, toast position, calendar height, dashboard frame).
