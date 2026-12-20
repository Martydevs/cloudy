## Context

See the proposal. `AppShell` already solves the same padding problem for trays with CSS variables (`--youtube-tray-h`,
`--song-tray-h`, `--audio-tray-h`) in `trayPadding`; this change reuses that pattern for selection bars.

## Decisions

1. **One `<header>`.** The actions area renders only with `$slots.actions`. The duplicated branch is removed.
2. **Optional title.** An omitted `title` is taken from `useCurrentNavItem()`. `title=""` (empty) or `hideTitle` →
   `<h1 class="sr-only">` with the navigation label, for detail pages that load their title (avoids a «Canciones» → name
   flash).
3. **The navigation description is used only when the title also comes from it.** A detail page with its own title never
   inherits the section description.
4. **`gap`: `'sm' | 'md' | 'lg' | 'xl'`** (gap-3 lg:gap-4 / gap-4 / gap-6 / gap-8) in a map of literals (Tailwind only sees
   whole class names). It replaces `wideSpacing`. `width`: `'default' | 'narrow' | 'fluid'`; `narrow` = `mx-auto max-w-3xl`;
   `fluid` documents that the page lives in the `calendar` layout. **Limit:** `AppShell`'s `<main>` owns `max-w-7xl`; `width`
   only acts inside it.
5. **`headTitle`** (optional): defaults to `<title> · Cloudy`; pages with a dynamic title («Hola, Ana») set their tab title.
6. **Selection-bar padding through a CSS variable**, like trays: `useSelectionBarInset(el)` measures the bar with
   `useElementSize` (VueUse) and publishes `--selection-bar-h` on `<html>`; it removes it on unmount. `AppShell.trayPadding`
   adds it. Below `lg` the bar stacks over the trays (added); from `lg` it floats beside them (`max()` with the trays).
7. **No Teleport to the layout** for the header (Teleport SSR hydration gotcha in `AGENTS.md`).

## Decisions taken during implementation

8. **Widths match the pages, not a guess.** `narrow` is `max-w-2xl` (Mi perfil's existing width; `max-w-3xl` would have widened
   it) and a `form` width (`max-w-5xl`) covers the two-column calendar forms. `WorkDayForm` and `FileExplorer` render
   `DashboardPage` themselves, because they own the header of the pages that delegate to them.
9. **Header row.** The title block is `flex-1 basis-64`: it gives up width before pushing the actions to another row (the old
   Soundboard header behaved like this, and its 30 rem `SoundGlobalBar` would otherwise drop below the title between 1024 and
   ~1200 px). Below `sm` the actions area is `w-full`, so an action can stretch (`w-full sm:w-auto`, the Calendario switch).
10. **Selection-bar gap from `lg`.** The bar publishes only its height; `AppShell` adds its 1 rem gap as
    `min(var(--selection-bar-h,0px), 1rem)`, which is 0 without a bar, so the padding with nothing selected is exactly the old one.
11. **`/youtube/<id>` keeps its title under the player.** The player renders from the URL id at once and the data arrives later
    under it, with a skeleton that reserves its height. A visible header title above the player would push it down on arrival
    (CLS, principle I), so the page uses `hideTitle`: the `<h1>` carries the video name for screen readers and the visible copy
    under the player is `aria-hidden` text, not a second heading (duplicate headings would also break e2e queries by name under
    Playwright's strict mode). `/archivos/ver/<id>` also uses `hideTitle`, with the name in its side card as an `h2` (as planned).
12. **Loading `<h1>` text kept.** Detail pages that used to say «Canción» / «Generación» while loading keep that text
    (`:title` with the fallback plus `:hide-title="!data"`) instead of the section label.

## Performance

No route gains a dependency: `DashboardPage` and the two composables are a few hundred bytes and replace inline markup, so
the 250 KB per-route budget is unaffected.

## Risks

- E2E using `getByRole('heading')`: there must be exactly one `h1` per page.
- Pages with an outer `gap-8` (canciones, youtube) move to `gap="xl"` with everything inside `DashboardPage`; check by eye.
- Selection-bar height on a phone with three stacked actions (~208 px): verify at 360 px with trays open
  (`test/e2e/responsive-theme.spec.ts` asserts it for Usuarios).
- Visual spacing changes accepted: Canciones / YouTube header-to-input gap 16 → 32 px (`gap="xl"`), Soundboard 20 → 24 px,
  Peticiones description no longer capped at `max-w-2xl`, folder titles wrap instead of truncating, the Canciones and Soundboard
  detail titles move into the page header (Canciones: above the service banner).
